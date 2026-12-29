import { appendInlineHintElements, type InlineHintToken } from "../../shared/xboxIcons.ts";
import {
  BERSERK_DURATION_SEC,
  BERSERK_RAGE_COST,
  GAME_TITLE,
  LEVEL_IDS,
  PLAYER_MAX_RAGE,
  PLAYER_MAX_STAMINA,
  RAGE_BAR_SIZE,
  SHOCKWAVE_RAGE_COST,
  SMITE_RAGE_COST,
  getWeaponSpec,
  type BossPhase,
  type LevelId,
  type RankGrade,
  type WeaponKind,
} from "./config.ts";
import { getLevelDefinition } from "./levels.ts";
import type {
  BrawlSimulation,
  BrawlStateSnapshot,
  EndOptionId,
  GameMode,
  HudToast,
  MenuOptionId,
  PauseOptionId,
} from "./simulation.ts";

const LOGICAL_W = 1280;
const LOGICAL_H = 720;

const MIN_LOOK_SENSITIVITY = 0.5;
const MAX_LOOK_SENSITIVITY = 2.0;
const LOOK_SENSITIVITY_STEP = 0.25;
const SVG_NS = "http://www.w3.org/2000/svg";
const CHARGE_RING_RADIUS = 23;
const CHARGE_RING_CIRCUMFERENCE = Number((2 * Math.PI * CHARGE_RING_RADIUS).toFixed(2));

const VIGNETTE_HIT = "inset 0 0 135px rgba(217, 35, 41, 0.72)";
const VIGNETTE_LOW_HP = "inset 0 0 120px rgba(175, 18, 24, 0.62)";
const VIGNETTE_BERSERK =
  "inset 0 0 115px rgba(245, 158, 11, 0.45), inset 0 0 42px rgba(217, 35, 41, 0.65)";
const VIGNETTE_PARRY = "inset 0 0 90px rgba(70, 249, 255, 0.44)";
const VIGNETTE_SMITE = "inset 0 0 110px rgba(70, 249, 255, 0.42)";

interface BarHudBossInfo {
  readonly name: string;
  readonly hp: number;
  readonly maxHp: number;
  readonly phase?: BossPhase;
}

interface MutableBarHudBossInfo {
  name: string;
  hp: number;
  maxHp: number;
  phase: BossPhase;
}

type RageStatusTier =
  | "building"
  | "shockwave-ready"
  | "berserk-ready"
  | "smite-ready"
  | "berserk-active"
  | "smite-aiming";

export interface BarHudSimOptions {
  snapshot?: BrawlStateSnapshot;
  useXboxControls: boolean;
  gamepadConnected?: boolean;
  pointerLocked?: boolean;
  killFeed?: readonly string[];
  pauseFocusIndex?: number;
  audioMuted?: boolean;
  lookSensitivity?: number;
  hiddenForCapture?: boolean;
}

export interface BarHudInput {
  readonly snapshot: BrawlStateSnapshot;
  readonly toast: HudToast | null;
  readonly menuSelectedIndex: number;
  readonly howToPlayOpen: boolean;
  readonly pauseSelectedIndex: number;
  readonly pauseFocusIndex?: number;
  readonly endSelectedIndex: number;
  readonly useXboxControls: boolean;
  readonly gamepadConnected?: boolean;
  readonly pointerLocked?: boolean;
  readonly targetedPickupDurability?: number;
  readonly targetedPickupMaxDurability?: number;
  readonly targetedPickupAmmo?: number;
  readonly targetedPickupMaxAmmo?: number;
  readonly boss?: BarHudBossInfo | null;
  readonly killFeed?: readonly string[];
  readonly audioMuted?: boolean;
  readonly lookSensitivity?: number;
  readonly hiddenForCapture?: boolean;
}

export interface BarHudCallbacks {
  readonly onSelectMenuOption?: (option: MenuOptionId) => void;
  readonly onHoverMenuOption?: (index: number) => void;
  readonly onSelectLevel?: (levelId: LevelId) => void;
  readonly onSelectPauseOption?: (option: PauseOptionId) => void;
  readonly onHoverPauseOption?: (index: number) => void;
  readonly onSelectEndOption?: (option: EndOptionId) => void;
  readonly onHoverEndOption?: (index: number) => void;
  readonly onPointerLockMouseDown?: () => void;
  readonly onPointerLockRequest?: () => void;
  readonly onToggleMute?: () => void;
  readonly onChangeSensitivity?: (nextSensitivity: number) => void;
}

interface ControlGuideRow {
  readonly action: string;
  readonly xboxTokens: readonly InlineHintToken[];
  readonly keyboardKeys: readonly string[];
}

interface BrawlTipSpec {
  readonly title: string;
  readonly colorHex: string;
  readonly xboxTokens: readonly InlineHintToken[];
  readonly keyboardParts: readonly (string | { readonly key: string })[];
}

const CONTROL_GUIDE_ROWS: readonly ControlGuideRow[] = [
  { action: "Move / Sprint", xboxTokens: [{ glyph: "LS" }], keyboardKeys: ["WASD", "Hold Shift"] },
  { action: "Look / Aim", xboxTokens: [{ glyph: "RS" }], keyboardKeys: ["Mouse"] },
  {
    action: "Strike / Hold Heavy / Fire",
    xboxTokens: [{ glyph: "RT" }],
    keyboardKeys: ["LMB"],
  },
  {
    action: "Block & Timed Parry",
    xboxTokens: [{ glyph: "LT" }],
    keyboardKeys: ["RMB", "E"],
  },
  { action: "Front Kick (Bowl Foes)", xboxTokens: [{ glyph: "LB" }], keyboardKeys: ["Tap Shift"] },
  { action: "Grab / Hold Drop", xboxTokens: [{ glyph: "RB" }], keyboardKeys: ["F", "G"] },
  { action: "Throw Held Weapon", xboxTokens: [{ glyph: "Y" }], keyboardKeys: ["Q"] },
  {
    action: "3-Tier Rage Power",
    xboxTokens: [{ glyph: "X" }, "/", { glyph: "DPAD" }],
    keyboardKeys: ["R", "1/2/3"],
  },
  {
    action: "Jump / Crouch",
    xboxTokens: [{ glyph: "A" }, "/", { glyph: "B" }],
    keyboardKeys: ["Space", "B"],
  },
  { action: "Pause / Settings", xboxTokens: [{ glyph: "MENU" }], keyboardKeys: ["Esc"] },
];

const BRAWL_TIPS: readonly BrawlTipSpec[] = [
  {
    title: "CALM BEFORE THE STORM",
    colorHex: "#f87171",
    xboxTokens: [
      "Scout first or grab a weapon. Throwing a punch, crossing Prison's yellow line, or pulling the Moose Machete with ",
      { glyph: "RB" },
      " ignites chaos!",
    ],
    keyboardParts: [
      "Scout first or grab a weapon. Throwing a punch, crossing Prison's yellow line, or pulling the Moose Machete with ",
      { key: "F" },
      " ignites chaos!",
    ],
  },
  {
    title: "BLOCK, PARRY & UPPERCUT",
    colorHex: "#46f9ff",
    xboxTokens: [
      "Tap ",
      { glyph: "LT" },
      " as a swing lands to Parry for 0 damage & +18 Rage. Strike while blocking for a knockdown uppercut!",
    ],
    keyboardParts: [
      "Tap ",
      { key: "RMB" },
      " as a swing lands to Parry for 0 damage & +18 Rage. Strike while blocking for a knockdown uppercut!",
    ],
  },
  {
    title: "WEAPONS, FIREARMS & KO KICK",
    colorHex: "#fbbf24",
    xboxTokens: [
      "Bottles & cues break into sharp shards; empty guns become tough clubs. Kick with ",
      { glyph: "LB" },
      " to chain-bowl crowds!",
    ],
    keyboardParts: [
      "Bottles & cues break into sharp shards; empty guns become tough clubs. Tap ",
      { key: "Shift" },
      " to kick & bowl crowds (hold + move to Sprint)!",
    ],
  },
  {
    title: "3-TIER RAGE: SHOCKWAVE • BERSERK • SMITE",
    colorHex: "#ef4444",
    xboxTokens: [
      "Press ",
      { glyph: "X" },
      " for highest tier, or ",
      { glyph: "DPAD" },
      " (Up/Right/Down) anytime for Shockwave, Berserk, or Smite—even at full Rage!",
    ],
    keyboardParts: [
      "Press ",
      { key: "R" },
      " for highest tier, or ",
      { key: "1" },
      "/",
      { key: "2" },
      "/",
      { key: "3" },
      " anytime for Shockwave, Berserk, or Smite—even at full Rage!",
    ],
  },
];

const RANK_TITLES: Readonly<Record<RankGrade, string>> = {
  S: "CRIMSON LEGEND",
  A: "BARROOM BRAWLER",
  B: "TOUGH CUSTOMER",
  C: "LAST CALL SURVIVOR",
};

const WEAPON_KIND_LABELS: Readonly<Record<WeaponKind, string>> = {
  blunt: "BLUNT",
  "heavy-blunt": "HEAVY BLUNT",
  sharp: "SHARP",
  firearm: "FIREARM",
};

const LEVEL_ERA_BADGES: Readonly<Record<LevelId, string>> = {
  "biker-bar": "1970s",
  disco: "1978",
  prison: "1994",
};

function encodeSvgDataUri(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const LEVEL_THUMBNAIL_URIS: Readonly<Record<LevelId, string>> = {
  "biker-bar": encodeSvgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 264 96">` +
      `<defs>` +
      `<linearGradient id="bbBg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2a1b13"/><stop offset="56%" stop-color="#5a513e"/><stop offset="100%" stop-color="#232528"/></linearGradient>` +
      `<linearGradient id="bbFloor" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#5c5e61"/><stop offset="100%" stop-color="#2c2e31"/></linearGradient>` +
      `<radialGradient id="bbAmber" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#ffc35c" stop-opacity="0.72"/><stop offset="100%" stop-color="#f59e0b" stop-opacity="0"/></radialGradient>` +
      `<radialGradient id="bbPool" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#22c55e" stop-opacity="0.62"/><stop offset="100%" stop-color="#0e7a49" stop-opacity="0"/></radialGradient>` +
      `<radialGradient id="bbCyan" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#e8ffff" stop-opacity="0.92"/><stop offset="35%" stop-color="#00e5ff" stop-opacity="0.45"/><stop offset="100%" stop-color="#00d8ff" stop-opacity="0"/></radialGradient>` +
      `<linearGradient id="bbBlade" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ffffff"/><stop offset="100%" stop-color="#94a3b8"/></linearGradient>` +
      `</defs>` +
      `<rect width="264" height="96" fill="url(#bbBg)"/>` +
      `<rect y="20" width="264" height="24" fill="#9a9171" opacity="0.58"/>` +
      `<rect y="44" width="264" height="17" fill="#354430"/>` +
      `<rect y="43" width="264" height="2.5" fill="#4e311e"/>` +
      `<rect y="61" width="264" height="35" fill="url(#bbFloor)"/>` +
      `<polygon points="0,14 132,3 264,14 264,19 132,8 0,19" fill="#3b2618"/>` +
      `<rect y="18" width="264" height="4" fill="#2b1b10"/>` +
      `<rect x="126" y="7" width="12" height="13" fill="#3b2618"/>` +
      `<rect x="125" y="16" width="14" height="6" fill="#c8c8c8" stroke="#52565a" stroke-width="0.8"/>` +
      `<rect x="52" y="16" width="10" height="5" fill="#c8c8c8"/>` +
      `<rect x="202" y="16" width="10" height="5" fill="#c8c8c8"/>` +
      `<rect x="150" y="25" width="114" height="3" fill="#3b2618"/>` +
      `<rect x="158" y="28" width="3" height="16" fill="#2b1b10"/>` +
      `<rect x="184" y="28" width="3" height="16" fill="#2b1b10"/>` +
      `<rect x="210" y="28" width="3" height="16" fill="#2b1b10"/>` +
      `<rect x="236" y="28" width="3" height="16" fill="#2b1b10"/>` +
      `<circle cx="230" cy="20" r="32" fill="url(#bbCyan)"/>` +
      `<rect x="224" y="16" width="12" height="6" rx="1" fill="#e8ffff"/>` +
      `<rect x="232" y="42" width="18" height="22" rx="4" fill="#3b1414" stroke="#facc15" stroke-width="1.2"/>` +
      `<rect x="236" y="47" width="10" height="7" fill="#fb923c" opacity="0.85"/>` +
      `<circle cx="34" cy="34" r="34" fill="url(#bbAmber)"/>` +
      `<rect x="2" y="24" width="66" height="6" fill="#3b2618"/>` +
      `<rect x="12" y="30" width="10" height="6" fill="#ffb84d"/>` +
      `<rect x="44" y="30" width="10" height="6" fill="#ffb84d"/>` +
      `<rect x="0" y="50" width="68" height="22" fill="#4b2c1a" stroke="#1e110a" stroke-width="1"/>` +
      `<rect x="0" y="47" width="70" height="4" fill="#6b4125"/>` +
      `<rect x="14" y="41" width="3" height="6" fill="#2e9645"/>` +
      `<rect x="24" y="42" width="4" height="5" fill="#f5d0a9"/>` +
      `<rect x="48" y="41" width="3" height="6" fill="#2e9645"/>` +
      `<rect x="72" y="57" width="12" height="4" rx="1" fill="#b22222"/>` +
      `<rect x="74" y="61" width="2" height="12" fill="#2b1b10"/>` +
      `<rect x="80" y="61" width="2" height="12" fill="#2b1b10"/>` +
      `<circle cx="132" cy="40" r="40" fill="url(#bbPool)"/>` +
      `<line x1="116" y1="18" x2="116" y2="31" stroke="#1f2328" stroke-width="1.5"/>` +
      `<line x1="148" y1="18" x2="148" y2="31" stroke="#1f2328" stroke-width="1.5"/>` +
      `<polygon points="104,37 160,37 154,30 110,30" fill="#0e7a49" stroke="#06301c" stroke-width="1"/>` +
      `<rect x="108" y="37" width="48" height="2.5" fill="#34d399"/>` +
      `<polygon points="94,58 170,58 178,70 86,70" fill="#1f6b36" stroke="#4e311e" stroke-width="2.5"/>` +
      `<rect x="86" y="70" width="92" height="6" fill="#4a2816"/>` +
      `<rect x="92" y="76" width="6" height="12" fill="#2b160c"/>` +
      `<rect x="166" y="76" width="6" height="12" fill="#2b160c"/>` +
      `<circle cx="128" cy="63" r="1.8" fill="#f8fafc"/>` +
      `<circle cx="136" cy="65" r="1.8" fill="#facc15"/>` +
      `<circle cx="141" cy="62" r="1.8" fill="#ef4444"/>` +
      `<polygon points="62,78 118,78 128,88 54,88" fill="#8b0608"/>` +
      `<rect x="74" y="80" width="32" height="5" fill="#cc1111"/>` +
      `<polygon points="154,80 218,80 228,92 146,92" fill="#7d0305"/>` +
      `<rect x="170" y="83" width="34" height="5" fill="#e01818"/>` +
      `<g transform="translate(200,38)">` +
      `<rect x="-11" y="32" width="9" height="22" fill="#1d2633"/>` +
      `<rect x="2" y="32" width="9" height="22" fill="#161d28"/>` +
      `<rect x="-14" y="10" width="28" height="24" fill="#211d34" stroke="#0c0c0e" stroke-width="1.2"/>` +
      `<rect x="-5" y="10" width="10" height="23" fill="#4a1619"/>` +
      `<rect x="-10" y="16" width="6" height="5" fill="#dc2626"/>` +
      `<g transform="translate(-14,14) rotate(-24)">` +
      `<rect x="-7" y="0" width="8" height="18" fill="#d9a37c"/>` +
      `<polygon points="-4,16 -38,10 -43,16 -4,21" fill="url(#bbBlade)"/>` +
      `<polygon points="-24,13 -38,10 -43,16 -26,18" fill="#dc2626"/>` +
      `</g>` +
      `<rect x="14" y="12" width="8" height="18" fill="#c7916b"/>` +
      `<rect x="-9" y="-6" width="18" height="17" fill="#dfa882" stroke="#24160e" stroke-width="1.2"/>` +
      `<rect x="-10" y="-8" width="20" height="6" fill="#b91c1c"/>` +
      `<rect x="-9" y="5" width="8" height="5" fill="#7d0305"/>` +
      `<rect x="-7" y="6" width="4" height="3" fill="#f07882"/>` +
      `<rect x="0" y="6" width="9" height="5" fill="#241914"/>` +
      `</g>` +
      `<rect x="150" y="42" width="6" height="6" fill="#e01818"/><polygon points="156,42 159,44 159,50 156,48" fill="#8b0608"/>` +
      `<rect x="164" y="34" width="5" height="5" fill="#dc2626"/>` +
      `<rect x="142" y="52" width="4" height="4" fill="#ef4444"/>` +
      `<rect x="158" y="49" width="4" height="4" fill="#facc15"/>` +
      `<rect x="172" y="43" width="3" height="3" fill="#fef08a"/>` +
      `</svg>`,
  ),
  disco: encodeSvgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 264 96">` +
      `<defs>` +
      `<linearGradient id="dcBg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#19142b"/><stop offset="58%" stop-color="#22193a"/><stop offset="100%" stop-color="#140c18"/></linearGradient>` +
      `<linearGradient id="dcBeamMag" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ff3ec8" stop-opacity="0.46"/><stop offset="100%" stop-color="#ff3ec8" stop-opacity="0"/></linearGradient>` +
      `<linearGradient id="dcBeamGrn" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#22ff7a" stop-opacity="0.42"/><stop offset="100%" stop-color="#22ff7a" stop-opacity="0"/></linearGradient>` +
      `<linearGradient id="dcSmite" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#00d8fe" stop-opacity="0"/><stop offset="35%" stop-color="#46f9ff" stop-opacity="0.55"/><stop offset="50%" stop-color="#ffffff" stop-opacity="0.9"/><stop offset="65%" stop-color="#46f9ff" stop-opacity="0.55"/><stop offset="100%" stop-color="#00d8fe" stop-opacity="0"/></linearGradient>` +
      `<radialGradient id="dcBallGlow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#e8ffff" stop-opacity="0.72"/><stop offset="45%" stop-color="#00e5ff" stop-opacity="0.28"/><stop offset="100%" stop-color="#00d8fe" stop-opacity="0"/></radialGradient>` +
      `<radialGradient id="dcBall" cx="38%" cy="35%" r="60%"><stop offset="0%" stop-color="#ffffff"/><stop offset="55%" stop-color="#cbd5e1"/><stop offset="100%" stop-color="#475569"/></radialGradient>` +
      `</defs>` +
      `<rect width="264" height="96" fill="url(#dcBg)"/>` +
      `<rect x="0" y="0" width="264" height="14" fill="#1d1830"/>` +
      `<rect x="12" y="4" width="240" height="3" fill="#00f5b8"/>` +
      `<rect x="34" y="11" width="196" height="2.5" fill="#00f5b8" opacity="0.82"/>` +
      `<rect x="44" y="16" width="176" height="5" fill="none" stroke="#94a3b8" stroke-width="1.3"/>` +
      `<line x1="66" y1="16" x2="84" y2="21" stroke="#94a3b8" stroke-width="1"/>` +
      `<line x1="110" y1="16" x2="128" y2="21" stroke="#94a3b8" stroke-width="1"/>` +
      `<line x1="154" y1="16" x2="172" y2="21" stroke="#94a3b8" stroke-width="1"/>` +
      `<line x1="198" y1="16" x2="216" y2="21" stroke="#94a3b8" stroke-width="1"/>` +
      `<polygon points="56,21 16,86 96,86" fill="url(#dcBeamMag)"/>` +
      `<polygon points="208,21 168,86 248,86" fill="url(#dcBeamGrn)"/>` +
      `<circle cx="132" cy="30" r="24" fill="url(#dcBallGlow)"/>` +
      `<line x1="132" y1="7" x2="132" y2="21" stroke="#cbd5e1" stroke-width="1.6"/>` +
      `<circle cx="132" cy="30" r="10.5" fill="url(#dcBall)" stroke="#64748b" stroke-width="1"/>` +
      `<rect x="126" y="25" width="4" height="4" fill="#ffffff"/>` +
      `<rect x="132" y="28" width="4" height="4" fill="#e0f2fe"/>` +
      `<rect x="128" y="33" width="4" height="3" fill="#94a3b8"/>` +
      `<rect x="192" y="31" width="72" height="3" fill="#ff3ec8"/>` +
      `<rect x="194" y="34" width="70" height="16" fill="#21152c" opacity="0.88"/>` +
      `<rect x="92" y="42" width="80" height="19" fill="#1e172a" stroke="#00d8fe" stroke-width="1.2"/>` +
      `<rect x="100" y="47" width="8" height="10" fill="#ff3ec8"/>` +
      `<rect x="111" y="50" width="8" height="7" fill="#00d8fe"/>` +
      `<rect x="122" y="45" width="8" height="12" fill="#f7ea00"/>` +
      `<rect x="133" y="48" width="8" height="9" fill="#00f5b8"/>` +
      `<rect x="144" y="46" width="8" height="11" fill="#ff3ec8"/>` +
      `<rect x="155" y="51" width="8" height="6" fill="#00d8fe"/>` +
      `<rect y="61" width="264" height="35" fill="#381e18"/>` +
      `<polygon points="24,64 60,64 56,74 16,74" fill="#00d8fe"/>` +
      `<polygon points="64,64 100,64 98,74 60,74" fill="#f7ea00"/>` +
      `<polygon points="104,64 140,64 140,74 102,74" fill="#00d8fe"/>` +
      `<polygon points="144,64 180,64 182,74 144,74" fill="#f7ea00"/>` +
      `<polygon points="184,64 220,64 226,74 186,74" fill="#00d8fe"/>` +
      `<polygon points="12,77 54,77 48,90 4,90" fill="#f7ea00"/>` +
      `<polygon points="58,77 98,77 96,90 52,90" fill="#00d8fe"/>` +
      `<polygon points="102,77 142,77 142,90 100,90" fill="#f7ea00"/>` +
      `<polygon points="146,77 186,77 190,90 146,90" fill="#00d8fe"/>` +
      `<polygon points="190,77 230,77 238,90 194,90" fill="#f7ea00"/>` +
      `<rect x="120" y="0" width="24" height="96" fill="url(#dcSmite)"/>` +
      `<g transform="translate(74,40)">` +
      `<rect x="-8" y="26" width="7" height="17" fill="#a21caf"/>` +
      `<rect x="1" y="26" width="7" height="17" fill="#86198f"/>` +
      `<rect x="-10" y="9" width="20" height="18" fill="#d946ef" stroke="#3b0764" stroke-width="1"/>` +
      `<rect x="-16" y="10" width="6" height="14" fill="#c026d3"/>` +
      `<rect x="10" y="5" width="6" height="14" fill="#c026d3"/>` +
      `<rect x="-7" y="-2" width="14" height="11" fill="#8d5524"/>` +
      `<circle cx="0" cy="-6" r="10" fill="#181216"/>` +
      `</g>` +
      `<g transform="translate(188,38)">` +
      `<rect x="-9" y="28" width="8" height="18" fill="#1f1116"/>` +
      `<rect x="1" y="28" width="8" height="18" fill="#140a0e"/>` +
      `<rect x="-11" y="9" width="22" height="20" fill="#991b1b" stroke="#facc15" stroke-width="1"/>` +
      `<rect x="-3" y="9" width="6" height="20" fill="#facc15"/>` +
      `<rect x="-17" y="10" width="6" height="15" fill="#7f1d1d"/>` +
      `<rect x="11" y="10" width="6" height="15" fill="#7f1d1d"/>` +
      `<rect x="-7" y="-4" width="14" height="13" fill="#e5b88f"/>` +
      `<rect x="-8" y="-7" width="16" height="5" fill="#111114"/>` +
      `</g>` +
      `<rect x="112" y="46" width="5" height="5" fill="#e01818"/>` +
      `<rect x="148" y="38" width="5" height="5" fill="#dc2626"/>` +
      `<rect x="122" y="56" width="4" height="4" fill="#1e293b"/>` +
      `<rect x="142" y="58" width="4" height="4" fill="#46f9ff"/>` +
      `</svg>`,
  ),
  prison: encodeSvgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 264 96">` +
      `<defs>` +
      `<linearGradient id="prWall" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#c99742"/><stop offset="100%" stop-color="#9c6e26"/></linearGradient>` +
      `<linearGradient id="prCeil" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#e5eaef"/><stop offset="100%" stop-color="#c6cfd8"/></linearGradient>` +
      `<radialGradient id="prFluoro" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#ffffff" stop-opacity="0.85"/><stop offset="100%" stop-color="#e0f2fe" stop-opacity="0"/></radialGradient>` +
      `</defs>` +
      `<rect width="264" height="96" fill="url(#prWall)"/>` +
      `<g stroke="#7d551c" stroke-width="0.7" opacity="0.45">` +
      `<line x1="0" y1="24" x2="264" y2="24"/><line x1="0" y1="34" x2="264" y2="34"/><line x1="0" y1="44" x2="264" y2="44"/>` +
      `<line x1="36" y1="16" x2="36" y2="54"/><line x1="78" y1="16" x2="78" y2="54"/><line x1="120" y1="16" x2="120" y2="54"/>` +
      `<line x1="162" y1="16" x2="162" y2="54"/><line x1="204" y1="16" x2="204" y2="54"/><line x1="240" y1="16" x2="240" y2="54"/>` +
      `</g>` +
      `<rect width="264" height="16" fill="url(#prCeil)"/>` +
      `<ellipse cx="64" cy="9" rx="38" ry="12" fill="url(#prFluoro)"/>` +
      `<ellipse cx="198" cy="9" rx="38" ry="12" fill="url(#prFluoro)"/>` +
      `<rect x="34" y="5" width="60" height="4.5" rx="1" fill="#ffffff" stroke="#94a3b8" stroke-width="0.8"/>` +
      `<rect x="168" y="5" width="60" height="4.5" rx="1" fill="#ffffff" stroke="#94a3b8" stroke-width="0.8"/>` +
      `<rect y="27" width="264" height="5" fill="#2a323b"/>` +
      `<rect y="18" width="264" height="2" fill="#475569"/>` +
      `<g fill="#334155">` +
      `<rect x="14" y="18" width="2.5" height="10"/><rect x="34" y="18" width="2.5" height="10"/><rect x="54" y="18" width="2.5" height="10"/>` +
      `<rect x="74" y="18" width="2.5" height="10"/><rect x="94" y="18" width="2.5" height="10"/><rect x="114" y="18" width="2.5" height="10"/>` +
      `<rect x="134" y="18" width="2.5" height="10"/><rect x="154" y="18" width="2.5" height="10"/><rect x="174" y="18" width="2.5" height="10"/>` +
      `<rect x="194" y="18" width="2.5" height="10"/><rect x="214" y="18" width="2.5" height="10"/><rect x="234" y="18" width="2.5" height="10"/>` +
      `<rect x="252" y="18" width="2.5" height="10"/>` +
      `</g>` +
      `<rect x="206" y="32" width="38" height="22" fill="#1e252c"/>` +
      `<g fill="#64748b"><rect x="212" y="32" width="2" height="22"/><rect x="219" y="32" width="2" height="22"/><rect x="226" y="32" width="2" height="22"/><rect x="233" y="32" width="2" height="22"/></g>` +
      `<rect y="54" width="148" height="42" fill="#779072"/>` +
      `<rect x="148" y="54" width="116" height="42" fill="#d5cbb9"/>` +
      `<polygon points="145,54 152,54 166,96 156,96" fill="#e8c61e"/>` +
      `<polygon points="10,66 78,66 84,74 4,74" fill="#94a3b8" stroke="#334155" stroke-width="1.3"/>` +
      `<rect x="14" y="74" width="5" height="12" fill="#334155"/>` +
      `<rect x="66" y="74" width="5" height="12" fill="#334155"/>` +
      `<rect x="22" y="67" width="14" height="5" fill="#e2e8f0" stroke="#475569" stroke-width="0.7"/>` +
      `<rect x="46" y="67" width="14" height="5" fill="#fca5a5" stroke="#475569" stroke-width="0.7"/>` +
      `<polygon points="94,78 164,78 174,90 84,90" fill="#8f0709"/>` +
      `<rect x="108" y="81" width="40" height="5" fill="#dc2626"/>` +
      `<g transform="translate(106,42)">` +
      `<rect x="-8" y="26" width="7" height="18" fill="#b43e16"/>` +
      `<rect x="1" y="26" width="7" height="18" fill="#9a3412"/>` +
      `<rect x="-11" y="8" width="22" height="20" fill="#ea580c" stroke="#431407" stroke-width="1.1"/>` +
      `<rect x="-6" y="13" width="12" height="3" fill="#fed7aa" opacity="0.7"/>` +
      `<rect x="-16" y="10" width="6" height="14" fill="#d97706"/>` +
      `<g transform="translate(10,10) rotate(-32)">` +
      `<rect x="0" y="0" width="6" height="14" fill="#e2b996"/>` +
      `<rect x="4" y="-6" width="16" height="11" rx="1" fill="#cbd5e1" stroke="#334155" stroke-width="1"/>` +
      `</g>` +
      `<rect x="-7" y="-5" width="14" height="13" fill="#e2b996" stroke="#24160e" stroke-width="1"/>` +
      `<rect x="-7" y="-7" width="14" height="4" fill="#3f2b1d"/>` +
      `</g>` +
      `<g transform="translate(178,40)">` +
      `<rect x="-9" y="28" width="8" height="19" fill="#1e293b"/>` +
      `<rect x="1" y="28" width="8" height="19" fill="#0f172a"/>` +
      `<rect x="-12" y="8" width="24" height="21" fill="#475569" stroke="#0f172a" stroke-width="1.1"/>` +
      `<rect x="3" y="13" width="5" height="5" fill="#facc15"/>` +
      `<g transform="translate(-12,11) rotate(26)">` +
      `<rect x="-6" y="0" width="6" height="15" fill="#334155"/>` +
      `<rect x="-24" y="12" width="22" height="4" rx="1" fill="#0f172a" stroke="#64748b" stroke-width="0.7"/>` +
      `</g>` +
      `<rect x="12" y="10" width="6" height="16" fill="#334155"/>` +
      `<rect x="-8" y="-5" width="16" height="13" fill="#c9a582" stroke="#24160e" stroke-width="1"/>` +
      `<rect x="-10" y="-9" width="20" height="5" fill="#1e293b"/>` +
      `<rect x="-3" y="-8" width="6" height="2.5" fill="#facc15"/>` +
      `</g>` +
      `<rect x="136" y="45" width="6" height="6" fill="#e01818"/><polygon points="142,45 145,47 145,53 142,51" fill="#8b0608"/>` +
      `<rect x="148" y="38" width="5" height="5" fill="#dc2626"/>` +
      `<rect x="132" y="56" width="4" height="4" fill="#facc15"/>` +
      `<rect x="144" y="52" width="4" height="4" fill="#fef08a"/>` +
      `</svg>`,
  ),
};

const HUD_STYLES = `
.bar-hud-root {
  position: fixed;
  left: 50%;
  top: 50%;
  width: 1280px;
  height: 720px;
  transform-origin: center center;
  pointer-events: none;
  z-index: 2;
  font-family: "Bahnschrift", "Segoe UI", system-ui, -apple-system, sans-serif;
  color: #f8f5f5;
  user-select: none;
  box-sizing: border-box;
}
.bar-hud-root * {
  box-sizing: border-box;
}
.bar-vignette {
  position: absolute;
  inset: 0;
  pointer-events: none;
  opacity: 0;
  transition: opacity 110ms linear;
}
.bar-panel {
  background: linear-gradient(180deg, rgba(61, 14, 14, 0.92), rgba(22, 6, 7, 0.95));
  border: 2px solid #7d2020;
  outline: 1px solid #0a0303;
  border-radius: 3px;
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.68);
}

/* ---- Top-Left Status & Boss Banner (Title-Safe 36x28) ---- */
.bar-top-left {
  position: absolute;
  top: 28px;
  left: 36px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.bar-status-card {
  padding: 9px 15px;
  min-width: 268px;
  border-left: 5px solid #d92329;
}
.bar-status-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16px;
}
.bar-alive-count {
  font-size: 28px;
  font-weight: 900;
  letter-spacing: 1px;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
  line-height: 1.05;
}
.bar-clock {
  font-size: 17px;
  font-weight: 800;
  letter-spacing: 0.8px;
  color: #fbbf24;
  font-variant-numeric: tabular-nums;
}
.bar-brawl-badge {
  margin-top: 3px;
  font-size: 13.5px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #e2d5d6;
}
.bar-brawl-badge.brawl {
  color: #ff555a;
}
.bar-brawl-badge.boss {
  color: #facc15;
}
.bar-boss-banner {
  display: none;
  padding: 9px 14px;
  min-width: 316px;
  background: linear-gradient(180deg, rgba(83, 18, 20, 0.96), rgba(30, 6, 8, 0.97));
  border: 2px solid #d92329;
  outline: 1px solid #0a0303;
  border-radius: 3px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.72);
}
.bar-boss-banner.visible {
  display: block;
}
.bar-boss-banner.phase-2 {
  border-color: #facc15;
  box-shadow: 0 0 18px rgba(250, 204, 21, 0.35), 0 8px 24px rgba(0, 0, 0, 0.75);
}
.bar-boss-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 6px;
}
.bar-boss-name {
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  color: #ffffff;
}
.bar-boss-banner.phase-2 .bar-boss-name {
  color: #fef08a;
}
.bar-boss-hp-text {
  font-size: 14px;
  font-weight: 800;
  color: #fca5a5;
  font-variant-numeric: tabular-nums;
}
.bar-boss-track {
  height: 11px;
  background: #140607;
  border: 1.5px solid #7f1d1d;
  overflow: hidden;
}
.bar-boss-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #991b1b, #ef4444);
  transform-origin: left center;
}
.bar-boss-banner.phase-2 .bar-boss-fill {
  background: linear-gradient(90deg, #d92329, #facc15);
}

/* ---- Top-Right Score, Combo & Kill Feed (Title-Safe 36x28) ---- */
.bar-top-right {
  position: absolute;
  top: 28px;
  right: 36px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 7px;
}
.bar-score-card {
  padding: 9px 15px;
  min-width: 214px;
  text-align: right;
  border-right: 5px solid #d92329;
}
.bar-score-kicker {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 1.8px;
  text-transform: uppercase;
  color: #e69c9f;
}
.bar-score-val {
  margin-top: 2px;
  font-size: 26px;
  font-weight: 900;
  letter-spacing: 0.8px;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
  line-height: 1.05;
}
.bar-combo-badge {
  display: none;
  margin-top: 5px;
  padding: 3px 10px;
  background: #9e191d;
  border: 1.5px solid #facc15;
  border-radius: 2px;
  color: #fef08a;
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
}
.bar-combo-badge.visible {
  display: inline-block;
}
.bar-killfeed {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}
.bar-killfeed-item {
  padding: 4px 11px;
  background: rgba(24, 6, 8, 0.92);
  border-right: 3px solid #d92329;
  font-size: 13.5px;
  font-weight: 800;
  letter-spacing: 0.8px;
  text-transform: uppercase;
  color: #fecaca;
}

/* ---- Top-Center Toast & Zero-Overlap Pointer-Lock Prompt ---- */
.bar-toast {
  position: absolute;
  top: 22px;
  left: 50%;
  transform: translateX(-50%);
  padding: 7px 20px;
  background: linear-gradient(180deg, rgba(83, 20, 22, 0.96), rgba(26, 6, 8, 0.97));
  border: 2px solid #d92329;
  outline: 1px solid #0a0303;
  border-radius: 3px;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  color: #ffffff;
  white-space: nowrap;
  display: none;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.65);
}
.bar-toast.blood {
  border-color: #ef4444;
  color: #fecaca;
}
.bar-toast.alert {
  border-color: #f59e0b;
  color: #fef3c7;
}
.bar-toast.power {
  border-color: #facc15;
  color: #fef08a;
}
.bar-toast.info {
  border-color: #9e191d;
  color: #f8fafc;
}
.bar-lock-prompt {
  position: absolute;
  top: 66px;
  left: 50%;
  transform: translateX(-50%);
  display: none;
  padding: 7px 18px;
  background: linear-gradient(180deg, rgba(61, 14, 14, 0.94), rgba(22, 6, 7, 0.96));
  border: 2px solid #9e191d;
  outline: 1px solid #0a0303;
  border-radius: 3px;
  color: #ffffff;
  font-family: inherit;
  font-size: 15px;
  font-weight: 800;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  cursor: pointer;
  pointer-events: auto;
  white-space: nowrap;
}
.bar-lock-prompt.visible {
  display: block;
}
.bar-lock-prompt:hover {
  border-color: #ff4d52;
  color: #fef08a;
}

/* ---- Center Reactive Crosshair, Rings, Damage Arc & Late-Stage Locator ---- */
.bar-crosshair {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 8px;
  height: 8px;
  margin-left: -4px;
  margin-top: -4px;
  border-radius: 50%;
  background: #ffffff;
  border: 1.5px solid #0a0303;
  box-shadow: 0 0 6px rgba(0, 0, 0, 0.85);
}
.bar-crosshair.in-range {
  width: 12px;
  height: 12px;
  margin-left: -6px;
  margin-top: -6px;
  background: #ef4444;
  border-color: #fecaca;
}
.bar-crosshair.charging {
  width: 14px;
  height: 14px;
  margin-left: -7px;
  margin-top: -7px;
  background: rgba(250, 204, 21, 0.65);
  border: 2px solid #facc15;
}
.bar-crosshair.blocking {
  width: 14px;
  height: 14px;
  margin-left: -7px;
  margin-top: -7px;
  background: rgba(70, 249, 255, 0.45);
  border: 2px solid #46f9ff;
}
.bar-crosshair.smite {
  width: 16px;
  height: 16px;
  margin-left: -8px;
  margin-top: -8px;
  background: rgba(70, 249, 255, 0.55);
  border: 2px solid #e8ffff;
  box-shadow: 0 0 12px rgba(70, 249, 255, 0.9);
}
.bar-charge-ring {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 54px;
  height: 54px;
  margin-left: -27px;
  margin-top: -27px;
  opacity: 0;
  pointer-events: none;
}
.bar-charge-ring svg {
  display: block;
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}
.bar-charge-ring.visible {
  opacity: 1;
}
.bar-parry-arc {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 44px;
  height: 44px;
  margin-left: -22px;
  margin-top: -22px;
  border-radius: 50%;
  border: 3px solid transparent;
  border-left-color: #46f9ff;
  border-right-color: #46f9ff;
  opacity: 0;
  pointer-events: none;
}
.bar-parry-arc.blocking {
  opacity: 0.8;
}
.bar-parry-arc.parry {
  opacity: 1;
  border-color: #46f9ff;
  box-shadow: 0 0 14px rgba(70, 249, 255, 0.85);
}
.bar-hit-confirm {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 30px;
  height: 30px;
  margin-left: -15px;
  margin-top: -15px;
  opacity: 0;
  pointer-events: none;
}
.bar-hit-confirm.visible {
  opacity: 1;
}
.bar-hit-tick {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 10px;
  height: 3px;
  margin-left: -5px;
  margin-top: -1.5px;
  background: #ef4444;
  border-radius: 1px;
  box-shadow: 0 0 4px rgba(0, 0, 0, 0.9);
}
.bar-hit-confirm.ko .bar-hit-tick {
  background: #facc15;
  height: 3.5px;
  width: 12px;
  margin-left: -6px;
}
.bar-hit-tick.t1 {
  transform: rotate(45deg) translateX(9px);
}
.bar-hit-tick.t2 {
  transform: rotate(135deg) translateX(9px);
}
.bar-hit-tick.t3 {
  transform: rotate(225deg) translateX(9px);
}
.bar-hit-tick.t4 {
  transform: rotate(315deg) translateX(9px);
}
.bar-damage-arc {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 132px;
  height: 132px;
  margin-left: -66px;
  margin-top: -66px;
  border-radius: 50%;
  border: 6px solid transparent;
  border-top-color: #ef4444;
  opacity: 0;
  pointer-events: none;
}
.bar-damage-arc.visible {
  opacity: 0.92;
}
.bar-enemy-locator {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 164px;
  height: 164px;
  margin-left: -82px;
  margin-top: -82px;
  display: none;
  pointer-events: none;
}
.bar-enemy-locator.visible {
  display: block;
}
.bar-enemy-locator-arrow {
  position: absolute;
  top: -5px;
  left: 50%;
  margin-left: -9px;
  width: 0;
  height: 0;
  border-left: 9px solid transparent;
  border-right: 9px solid transparent;
  border-bottom: 14px solid #facc15;
}
.bar-pickup-prompt {
  position: absolute;
  left: 50%;
  top: calc(50% + 34px);
  transform: translateX(-50%);
  display: none;
  align-items: center;
  gap: 8px;
  padding: 7px 16px;
  background: linear-gradient(180deg, rgba(61, 14, 14, 0.95), rgba(20, 5, 6, 0.97));
  border: 2px solid #d92329;
  outline: 1px solid #0a0303;
  border-radius: 3px;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #ffffff;
  white-space: nowrap;
}
.bar-pickup-prompt.visible {
  display: inline-flex;
}
.bar-pickup-prompt.moose {
  border-color: #facc15;
  color: #fef08a;
}
.bar-smite-prompt {
  position: absolute;
  left: 50%;
  top: calc(50% + 76px);
  transform: translateX(-50%);
  display: none;
  align-items: center;
  gap: 8px;
  padding: 6px 16px;
  background: rgba(8, 28, 36, 0.94);
  border: 2px solid #46f9ff;
  border-radius: 3px;
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: #e8ffff;
  white-space: nowrap;
}
.bar-smite-prompt.visible {
  display: inline-flex;
}

/* ---- Bottom-Left Health, Stamina, KO Kick & 3-Tier Rage (Title-Safe 36x28) ---- */
.bar-bottom-left {
  position: absolute;
  bottom: 28px;
  left: 36px;
  width: 342px;
  padding: 9px 13px 10px;
  border-left: 5px solid #d92329;
}
.bar-meter-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 4px;
}
.bar-meter-label {
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  color: #f0dfe0;
}
.bar-meter-val {
  font-size: 22px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
.bar-meter-val.low {
  color: #ff6b6b;
}
.bar-hp-track {
  height: 16px;
  background: #140607;
  border: 1.5px solid #7f1d1d;
  overflow: hidden;
}
.bar-hp-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #a3161b, #ef4444);
  transform-origin: left center;
}
.bar-hp-fill.low {
  background: linear-gradient(90deg, #dc2626, #fca5a5);
}
.bar-submeter-row {
  margin-top: 6px;
  display: grid;
  grid-template-columns: 1fr 94px;
  align-items: end;
  gap: 8px;
}
.bar-stamina-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.bar-stamina-lbl {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.7px;
  text-transform: uppercase;
  color: #d6c3c5;
  line-height: 1;
}
.bar-stamina-track {
  height: 7px;
  background: #160c0c;
  border: 1px solid #6b411d;
  overflow: hidden;
}
.bar-stamina-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #b45309, #fbbf24);
  transform-origin: left center;
}
.bar-kick-pip {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.bar-kick-pip-lbl {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.6px;
  text-transform: uppercase;
  color: #a89496;
  text-align: right;
  line-height: 1;
}
.bar-kick-pip.ready .bar-kick-pip-lbl {
  color: #facc15;
}
.bar-kick-pip-track {
  height: 5px;
  background: #160c0c;
  border: 1px solid #591c1f;
  overflow: hidden;
}
.bar-kick-pip-fill {
  height: 100%;
  width: 100%;
  background: #f59e0b;
  transform-origin: left center;
}
.bar-kick-pip.ready .bar-kick-pip-fill {
  background: #facc15;
}
.bar-rage-section {
  margin-top: 9px;
  padding-top: 8px;
  border-top: 1px solid rgba(158, 25, 29, 0.55);
}
.bar-rage-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
  min-height: 22px;
}
.bar-rage-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  color: #d6c3c5;
  white-space: nowrap;
}
.bar-rage-status.shockwave {
  color: #fde047;
}
.bar-rage-status.berserk {
  color: #ff6b6b;
}
.bar-rage-status.smite {
  color: #46f9ff;
}
.bar-rage-status.active {
  color: #fef08a;
}
.bar-rage-segments {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
}
.bar-rage-seg {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.bar-rage-track {
  height: 11px;
  background: #140607;
  border: 1.5px solid #591c1f;
  overflow: hidden;
}
.bar-rage-track.ready {
  border-color: #facc15;
  box-shadow: 0 0 9px rgba(250, 204, 21, 0.45);
}
.bar-rage-track.smite-ready {
  border-color: #46f9ff;
  box-shadow: 0 0 10px rgba(70, 249, 255, 0.55);
}
.bar-rage-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #9e191d, #f59e0b);
  transform-origin: left center;
  transform: scaleX(0);
}
.bar-rage-fill.ready {
  background: linear-gradient(90deg, #ef4444, #facc15);
}
.bar-rage-fill.smite-ready {
  background: linear-gradient(90deg, #0ea5e9, #46f9ff);
}
.bar-rage-seg-lbl {
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.7px;
  text-transform: uppercase;
  color: #b59a9c;
  white-space: nowrap;
}
.bar-rage-seg-lbl.ready {
  color: #fde047;
}
.bar-rage-seg-lbl.smite-ready {
  color: #46f9ff;
}

/* ---- Bottom-Right Weapon Card & Action Hints (Title-Safe 36x28) ---- */
.bar-bottom-right {
  position: absolute;
  bottom: 28px;
  right: 36px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}
.bar-weapon-card {
  min-width: 276px;
  padding: 9px 14px;
  border-right: 5px solid #d92329;
  text-align: right;
}
.bar-weapon-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.bar-weapon-kind {
  padding: 2px 8px;
  border-radius: 2px;
  background: #2b1114;
  border: 1.5px solid #9e191d;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #fca5a5;
}
.bar-weapon-kind.sharp {
  border-color: #ef4444;
  color: #fecaca;
}
.bar-weapon-kind.firearm {
  background: #2b210d;
  border-color: #facc15;
  color: #fef08a;
}
.bar-weapon-name {
  font-size: 22px;
  font-weight: 900;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  color: #ffffff;
}
.bar-weapon-dur-row {
  margin-top: 7px;
  display: flex;
  align-items: center;
  gap: 10px;
}
.bar-weapon-dur-track {
  flex: 1;
  height: 9px;
  background: #140607;
  border: 1px solid #591c1f;
  overflow: hidden;
}
.bar-weapon-dur-fill {
  height: 100%;
  width: 100%;
  background: linear-gradient(90deg, #b91c1c, #f87171);
  transform-origin: left center;
}
.bar-weapon-dur-fill.firearm {
  background: linear-gradient(90deg, #ca8a04, #facc15);
}
.bar-weapon-dur-text {
  min-width: 68px;
  font-size: 15px;
  font-weight: 900;
  color: #f8f5f5;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.bar-action-hints {
  display: inline-flex;
  align-items: center;
  gap: 11px;
  padding: 6px 13px;
  background: rgba(22, 6, 7, 0.93);
  border: 1.5px solid #7d2020;
  border-radius: 3px;
  font-size: 13.5px;
  font-weight: 800;
  letter-spacing: 0.6px;
  text-transform: uppercase;
  color: #e6d5d6;
}
.bar-hint-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

/* ---- Keycaps ---- */
.bar-keycap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 26px;
  padding: 2px 7px;
  border-radius: 3px;
  background: #241416;
  border: 1.5px solid #b84a4f;
  color: #ffffff;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.4px;
  line-height: 1.25;
}
.bar-keycap.inline {
  padding: 1px 6px;
  font-size: 13px;
  margin: 0 2px;
}

/* ---- Overlays (Authentic ref-09 Crimson Chrome, Zero Blur) ---- */
.bar-overlay {
  position: absolute;
  inset: 0;
  display: none;
  align-items: center;
  justify-content: center;
  background: rgba(10, 3, 4, 0.8);
  pointer-events: auto;
}
.bar-overlay.visible {
  display: flex;
}
.bar-overlay.menu-backdrop {
  background: linear-gradient(
    90deg,
    rgba(30, 5, 6, 0.95) 0%,
    rgba(24, 5, 6, 0.82) 38%,
    rgba(16, 4, 5, 0.18) 68%,
    rgba(10, 3, 4, 0) 100%
  );
  align-items: stretch;
  justify-content: flex-start;
}
.bar-overlay.pause-backdrop {
  background: linear-gradient(
    90deg,
    rgba(28, 5, 6, 0.95) 0%,
    rgba(20, 5, 6, 0.86) 55%,
    rgba(12, 4, 5, 0.78) 100%
  );
  align-items: stretch;
  justify-content: flex-start;
}
.bar-menu-shell {
  width: 100%;
  height: 100%;
  padding: 36px 36px 32px;
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: stretch;
  gap: 22px;
}
.bar-menu-left {
  width: 404px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-start;
}
.bar-eyebrow {
  display: inline-block;
  padding: 4px 11px;
  background: #8f1b1b;
  border: 1.5px solid #d92329;
  font-size: 13.5px;
  font-weight: 900;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #ffffff;
}
.bar-title {
  margin: 10px 0 0;
  font-size: 52px;
  font-weight: 900;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  color: #ffffff;
  line-height: 0.98;
  text-shadow: 0 4px 0 #7f1317, 0 10px 24px rgba(0, 0, 0, 0.85);
}
.bar-tagline {
  margin: 10px 0 0;
  font-size: 17px;
  font-weight: 700;
  letter-spacing: 0.5px;
  color: #e6b8ba;
}
.bar-record-strip {
  display: none;
  margin-top: 14px;
  padding: 9px 14px;
  background: linear-gradient(180deg, rgba(61, 14, 14, 0.94), rgba(22, 4, 4, 0.96));
  border: 1.5px solid #7d2020;
  border-left: 4px solid #d92329;
  font-size: 14.5px;
  font-weight: 800;
  letter-spacing: 0.7px;
  text-transform: uppercase;
  color: #fde68a;
  font-variant-numeric: tabular-nums;
}
.bar-record-strip.visible {
  display: block;
}
.bar-sidebar-menu {
  display: flex;
  flex-direction: column;
  gap: 9px;
  width: 100%;
}
.bar-sidebar-btn {
  width: 344px;
  min-height: 50px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 11px 18px;
  border-radius: 3px;
  background: linear-gradient(180deg, #322c2e, #201c1e);
  border: 2px solid #7d2020;
  outline: 1px solid #0a0303;
  color: #f3e4e5;
  font-family: inherit;
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 1.4px;
  text-transform: uppercase;
  text-align: left;
  cursor: pointer;
  pointer-events: auto;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.55);
}
.bar-sidebar-btn.selected {
  background: linear-gradient(90deg, #b91c1c, #7f1317);
  border-color: #facc15;
  color: #ffffff;
  box-shadow: 0 0 20px rgba(217, 35, 41, 0.55);
}
.bar-menu-footer {
  display: inline-flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 9px;
  max-width: 100%;
  padding: 6px 11px;
  background: linear-gradient(180deg, rgba(61, 14, 14, 0.92), rgba(22, 4, 4, 0.95));
  border: 1.5px solid #7d2020;
  border-radius: 3px;
  font-size: 13.5px;
  font-weight: 800;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: #e6d5d6;
  white-space: nowrap;
}
.bar-howto-drawer {
  display: none;
  flex: 1;
  align-self: center;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}
.bar-howto-drawer.visible {
  display: grid;
}

/* ---- Main Menu Bottom-Right Scenario Selector (ref-09 Framed Cards w/ Art) ---- */
.bar-level-selector {
  display: none;
  flex-direction: column;
  gap: 10px;
  width: 756px;
  max-width: 756px;
  align-self: flex-end;
  padding: 12px 12px 14px;
  background: linear-gradient(180deg, rgba(83, 32, 28, 0.94) 0%, rgba(40, 6, 5, 0.95) 45%, rgba(22, 4, 4, 0.97) 100%);
  border: 2px solid #7d2020;
  outline: 1px solid #0a0303;
  border-radius: 3px;
  box-shadow: 0 16px 38px rgba(0, 0, 0, 0.76);
  pointer-events: auto;
}
.bar-level-selector.visible {
  display: flex;
}
.bar-level-selector-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 7px;
  border-bottom: 1.5px solid #8f1b1b;
}
.bar-level-selector-title {
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #ffffff;
}
.bar-level-switch-hint {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13.5px;
  font-weight: 800;
  letter-spacing: 0.7px;
  text-transform: uppercase;
  color: #e6d5d6;
}
.bar-level-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 9px;
}
.bar-level-card {
  display: flex;
  flex-direction: column;
  padding: 0;
  background: #1a0607;
  border: 2px solid #7d2020;
  border-radius: 3px;
  overflow: hidden;
  text-align: left;
  font-family: inherit;
  color: #f8f5f5;
  cursor: pointer;
  pointer-events: auto;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.55);
}
.bar-level-card:hover {
  border-color: #d92329;
}
.bar-level-card.selected {
  background: #2b080a;
  border-color: #facc15;
  box-shadow: 0 0 20px rgba(217, 35, 41, 0.62);
}
.bar-level-card-art {
  width: 100%;
  height: 88px;
  display: block;
  object-fit: cover;
  background: #120607;
  border-bottom: 1.5px solid #7d2020;
}
.bar-level-card-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 9px;
  background: #8f1b1b;
  border-bottom: 1px solid #591012;
}
.bar-level-card.selected .bar-level-card-banner {
  background: linear-gradient(90deg, #c81e24, #8f1b1b);
}
.bar-level-card-title {
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  color: #ffffff;
  white-space: nowrap;
}
.bar-level-card-era {
  padding: 1px 6px;
  background: rgba(16, 4, 5, 0.78);
  border: 1px solid rgba(254, 240, 138, 0.45);
  border-radius: 2px;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.5px;
  color: #fde68a;
  white-space: nowrap;
}
.bar-level-card-body {
  padding: 7px 8px 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.bar-level-card-meta {
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.15px;
  text-transform: uppercase;
  color: #e6d5d6;
  line-height: 1.25;
}
.bar-level-card-record {
  display: inline-block;
  align-self: flex-start;
  padding: 2px 7px;
  border-radius: 2px;
  background: #100405;
  border: 1px solid #591c1f;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.5px;
  text-transform: uppercase;
  color: #b59a9c;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.bar-level-card-record.has-record {
  border-color: #d97706;
  color: #fde68a;
  background: rgba(120, 53, 15, 0.34);
}
.bar-level-card-accent {
  height: 3px;
  width: 100%;
  opacity: 0.5;
}
.bar-level-card.selected .bar-level-card-accent {
  opacity: 1;
}

/* ---- Pause Overlay w/ Audio Mute, Look Sensitivity & Guide Cards ---- */
.bar-pause-shell {
  width: 100%;
  height: 100%;
  padding: 32px 36px 28px 40px;
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: stretch;
  gap: 24px;
}
.bar-pause-left {
  width: 356px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  align-items: flex-start;
  gap: 10px;
}
.bar-pause-settings {
  width: 344px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  background: linear-gradient(180deg, rgba(83, 32, 28, 0.94), rgba(22, 4, 4, 0.96));
  border: 2px solid #7d2020;
  outline: 1px solid #0a0303;
  border-radius: 3px;
}
.bar-setting-row {
  width: 100%;
  min-height: 44px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 10px;
  border-radius: 3px;
  background: #1b0a0c;
  border: 2px solid #591c1f;
  color: #f8f5f5;
  font-family: inherit;
  cursor: pointer;
  pointer-events: auto;
}
.bar-setting-row.selected {
  background: linear-gradient(90deg, #8f1b1b, #531214);
  border-color: #facc15;
  box-shadow: 0 0 14px rgba(217, 35, 41, 0.45);
}
.bar-setting-label {
  font-size: 14.5px;
  font-weight: 900;
  letter-spacing: 1px;
  text-transform: uppercase;
  color: #ffffff;
}
.bar-setting-pill {
  padding: 3px 10px;
  border-radius: 2px;
  background: #14532d;
  border: 1.5px solid #4ade80;
  font-size: 13.5px;
  font-weight: 900;
  letter-spacing: 0.9px;
  text-transform: uppercase;
  color: #dcfce7;
}
.bar-setting-pill.muted {
  background: #7f1d1d;
  border-color: #f87171;
  color: #fecaca;
}
.bar-sens-controls {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.bar-sens-btn {
  width: 30px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 2px;
  background: #2e292b;
  border: 1.5px solid #9e191d;
  color: #ffffff;
  font-family: inherit;
  font-size: 17px;
  font-weight: 900;
  line-height: 1;
  cursor: pointer;
  pointer-events: auto;
}
.bar-sens-btn:hover {
  border-color: #facc15;
  background: #8f1b1b;
}
.bar-sens-val {
  min-width: 52px;
  text-align: center;
  font-size: 15px;
  font-weight: 900;
  color: #fef08a;
  font-variant-numeric: tabular-nums;
}
.bar-pause-guide {
  flex: 1;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  align-self: center;
}
.bar-guide-card {
  background: linear-gradient(180deg, rgba(83, 32, 28, 0.94) 0%, rgba(40, 6, 5, 0.95) 45%, rgba(22, 4, 4, 0.97) 100%);
  border: 2px solid #7d2020;
  outline: 1px solid #0a0303;
  border-radius: 3px;
  padding: 15px 18px;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.65);
}
.bar-guide-heading {
  text-align: center;
  font-size: 18px;
  font-weight: 900;
  letter-spacing: 2px;
  text-transform: uppercase;
  margin-bottom: 12px;
  padding: 5px 8px;
  background: #8f1b1b;
  border-bottom: 2px solid #d92329;
  color: #ffffff;
}
.bar-guide-heading.tips {
  background: #6b1518;
  border-bottom-color: #facc15;
  color: #fef08a;
}
.bar-ctrl-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.bar-ctrl-row {
  display: flex;
  align-items: center;
  gap: 7px;
}
.bar-ctrl-action {
  font-size: 15px;
  font-weight: 800;
  color: #ffffff;
  white-space: nowrap;
}
.bar-ctrl-dots {
  flex: 1;
  border-bottom: 2px dotted rgba(248, 113, 113, 0.28);
  transform: translateY(2px);
}
.bar-ctrl-keys {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: #e6d5d6;
  font-size: 14px;
  font-weight: 800;
  white-space: nowrap;
  flex-shrink: 0;
}
.bar-tip-list {
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.bar-tip-title {
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 0.9px;
  margin-bottom: 3px;
}
.bar-tip-body {
  font-size: 14.5px;
  font-weight: 600;
  color: #f0e2e3;
  line-height: 1.38;
}

/* ---- Victory & Defeat End Card (ref-09 Crimson Modal) ---- */
.bar-end-card {
  width: 740px;
  padding: 28px 36px 24px;
  background: linear-gradient(180deg, rgba(83, 32, 28, 0.96) 0%, rgba(40, 6, 5, 0.97) 45%, rgba(22, 4, 4, 0.98) 100%);
  border: 2px solid #d92329;
  outline: 1px solid #0a0303;
  border-radius: 3px;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.85);
  text-align: center;
}
.bar-end-title {
  margin: 10px 0 0;
  font-size: 46px;
  font-weight: 900;
  letter-spacing: 2px;
  text-transform: uppercase;
  color: #ffffff;
  text-shadow: 0 3px 0 #7f1317;
}
.bar-end-title.defeat {
  color: #fca5a5;
}
.bar-rank-banner {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 18px;
  margin: 16px 0;
  padding: 13px 20px;
  background: #140506;
  border: 1.5px solid #8f1b1b;
}
.bar-rank-badge {
  width: 60px;
  height: 60px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 36px;
  font-weight: 900;
  background: #8f1b1b;
  border: 2px solid #facc15;
  color: #fef08a;
  flex-shrink: 0;
}
.bar-rank-badge.rank-A {
  border-color: #ef4444;
  color: #fecaca;
}
.bar-rank-badge.rank-B {
  background: #271518;
  border-color: #d6c3c5;
  color: #ffffff;
}
.bar-rank-badge.rank-C {
  background: #1f1214;
  border-color: #7f5a5d;
  color: #d6c3c5;
}
.bar-rank-details {
  text-align: left;
}
.bar-rank-title {
  font-size: 14px;
  font-weight: 900;
  letter-spacing: 1.8px;
  text-transform: uppercase;
  color: #f87171;
}
.bar-rank-score {
  font-size: 32px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
  line-height: 1.1;
}
.bar-new-record {
  display: none;
  margin-left: 10px;
  padding: 2px 8px;
  background: rgba(250, 204, 21, 0.22);
  border: 1px solid #facc15;
  color: #fef08a;
  font-size: 13px;
  font-weight: 900;
  letter-spacing: 0.9px;
  vertical-align: middle;
}
.bar-new-record.visible {
  display: inline-block;
}
.bar-stats-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
  margin: 0 0 18px;
}
.bar-stat-box {
  background: #140506;
  border: 1.5px solid #6b1a1e;
  padding: 10px 10px;
}
.bar-stat-val {
  font-size: 25px;
  font-weight: 900;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.bar-stat-lbl {
  margin-top: 3px;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 1.1px;
  text-transform: uppercase;
  color: #e69c9f;
}
.bar-end-btn-row {
  display: flex;
  justify-content: center;
  gap: 12px;
}
.bar-end-btn {
  min-width: 204px;
  padding: 13px 18px;
  border-radius: 3px;
  border: 2px solid #7d2020;
  background: linear-gradient(180deg, #322c2e, #201c1e);
  color: #f3e4e5;
  font-family: inherit;
  font-size: 16px;
  font-weight: 900;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  cursor: pointer;
  pointer-events: auto;
}
.bar-end-btn.selected {
  border-color: #facc15;
  background: linear-gradient(180deg, #c81e24, #7f1317);
  color: #ffffff;
  box-shadow: 0 0 20px rgba(217, 35, 41, 0.5);
}
.bar-end-footer {
  margin-top: 14px;
  display: inline-flex;
  align-items: center;
  gap: 12px;
  padding: 6px 14px;
  background: rgba(20, 5, 6, 0.9);
  border: 1px solid #7d2020;
  border-radius: 3px;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 0.7px;
  text-transform: uppercase;
  color: #e6d5d6;
}
`;

export function formatBarClock(elapsedSec: number): string {
  const safe = Math.max(0, Math.floor(elapsedSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function clampLookSensitivity(value: number): number {
  const clamped = Math.max(MIN_LOOK_SENSITIVITY, Math.min(MAX_LOOK_SENSITIVITY, value));
  return Math.round(clamped * 100) / 100;
}

interface MutableBarHudInput {
  snapshot: BrawlStateSnapshot;
  toast: HudToast | null;
  menuSelectedIndex: number;
  howToPlayOpen: boolean;
  pauseSelectedIndex: number;
  pauseFocusIndex: number | undefined;
  endSelectedIndex: number;
  useXboxControls: boolean;
  gamepadConnected: boolean | undefined;
  pointerLocked: boolean | undefined;
  targetedPickupDurability: number | undefined;
  targetedPickupMaxDurability: number | undefined;
  targetedPickupAmmo: number | undefined;
  targetedPickupMaxAmmo: number | undefined;
  boss: BarHudBossInfo | null;
  killFeed: readonly string[] | undefined;
  audioMuted: boolean | undefined;
  lookSensitivity: number;
  hiddenForCapture: boolean | undefined;
}

/**
 * Zero-allocation reusable bridge that populates a single `BarHudInput` and
 * caches the active level's boss patron index across frames.
 */
export class BarHudInputBridge {
  private readonly bossScratch: MutableBarHudBossInfo = {
    name: "",
    hp: 0,
    maxHp: 1,
    phase: 1,
  };
  private inputScratch: MutableBarHudInput | null = null;
  private cachedWorldRevision = -1;
  private cachedBossIndex = -1;

  build(sim: BrawlSimulation, options: BarHudSimOptions): BarHudInput {
    const snapshot = options.snapshot ?? sim.getStateSnapshot();

    if (sim.worldRevision !== this.cachedWorldRevision) {
      this.cachedWorldRevision = sim.worldRevision;
      this.cachedBossIndex = -1;
    }

    let boss: BarHudBossInfo | null = null;
    if (snapshot.bossActive) {
      let bossPatron = this.cachedBossIndex >= 0 ? sim.patrons[this.cachedBossIndex] : undefined;
      if (!bossPatron || bossPatron.archetype !== "boss") {
        bossPatron = undefined;
        this.cachedBossIndex = -1;
        for (let i = 0; i < sim.patrons.length; i += 1) {
          const candidate = sim.patrons[i];
          if (candidate?.archetype === "boss") {
            this.cachedBossIndex = i;
            bossPatron = candidate;
            break;
          }
        }
      }
      if (bossPatron && bossPatron.state !== "downed") {
        this.bossScratch.name = bossPatron.name;
        this.bossScratch.hp = Math.max(0, Math.round(bossPatron.hp));
        this.bossScratch.maxHp = bossPatron.maxHp;
        this.bossScratch.phase = bossPatron.bossPhase;
        boss = this.bossScratch;
      }
    }

    let targetedPickupDurability: number | undefined;
    let targetedPickupMaxDurability: number | undefined;
    let targetedPickupAmmo: number | undefined;
    let targetedPickupMaxAmmo: number | undefined;
    const targeted = snapshot.targetedPickup;
    if (targeted) {
      let pickup: (typeof sim.pickups)[number] | undefined;
      for (let i = 0; i < sim.pickups.length; i += 1) {
        const candidate = sim.pickups[i];
        if (candidate?.id === targeted.id) {
          pickup = candidate;
          break;
        }
      }
      const spec = getWeaponSpec(targeted.weaponId);
      targetedPickupDurability = pickup ? pickup.durability : spec.durability;
      targetedPickupMaxDurability = spec.durability;
      if (spec.kind === "firearm") {
        targetedPickupAmmo = pickup?.ammo ?? spec.maxAmmo ?? 0;
        targetedPickupMaxAmmo = spec.maxAmmo ?? 0;
      }
    }

    const lookSensitivity = options.lookSensitivity ?? snapshot.lookSensitivity;
    if (!this.inputScratch) {
      this.inputScratch = {
        snapshot,
        toast: sim.toast,
        menuSelectedIndex: sim.menuSelectedIndex,
        howToPlayOpen: sim.howToPlayOpen,
        pauseSelectedIndex: sim.pauseSelectedIndex,
        pauseFocusIndex: options.pauseFocusIndex,
        endSelectedIndex: sim.endSelectedIndex,
        useXboxControls: options.useXboxControls,
        gamepadConnected: options.gamepadConnected,
        pointerLocked: options.pointerLocked,
        targetedPickupDurability,
        targetedPickupMaxDurability,
        targetedPickupAmmo,
        targetedPickupMaxAmmo,
        boss,
        killFeed: options.killFeed,
        audioMuted: options.audioMuted,
        lookSensitivity,
        hiddenForCapture: options.hiddenForCapture,
      };
      return this.inputScratch;
    }

    const out = this.inputScratch;
    out.snapshot = snapshot;
    out.toast = sim.toast;
    out.menuSelectedIndex = sim.menuSelectedIndex;
    out.howToPlayOpen = sim.howToPlayOpen;
    out.pauseSelectedIndex = sim.pauseSelectedIndex;
    out.pauseFocusIndex = options.pauseFocusIndex;
    out.endSelectedIndex = sim.endSelectedIndex;
    out.useXboxControls = options.useXboxControls;
    out.gamepadConnected = options.gamepadConnected;
    out.pointerLocked = options.pointerLocked;
    out.targetedPickupDurability = targetedPickupDurability;
    out.targetedPickupMaxDurability = targetedPickupMaxDurability;
    out.targetedPickupAmmo = targetedPickupAmmo;
    out.targetedPickupMaxAmmo = targetedPickupMaxAmmo;
    out.boss = boss;
    out.killFeed = options.killFeed;
    out.audioMuted = options.audioMuted;
    out.lookSensitivity = lookSensitivity;
    out.hiddenForCapture = options.hiddenForCapture;
    return out;
  }
}

/**
 * Convenience adapter building a `BarHudInput` from a live `BrawlSimulation`.
 */
export function createBarHudInputFromSim(
  sim: BrawlSimulation,
  options: BarHudSimOptions,
): BarHudInput {
  return new BarHudInputBridge().build(sim, options);
}

function createKeycap(doc: Document, label: string, inline = false): HTMLSpanElement {
  const el = doc.createElement("span");
  el.className = inline ? "bar-keycap inline" : "bar-keycap";
  el.textContent = label;
  return el;
}

function populateGuideCards(
  doc: Document,
  ctrlListEl: HTMLDivElement,
  tipListEl: HTMLDivElement,
  useXboxControls: boolean,
): void {
  ctrlListEl.dataset["inputMode"] = useXboxControls ? "xbox" : "keyboard-mouse";
  ctrlListEl.textContent = "";
  tipListEl.textContent = "";

  for (const row of CONTROL_GUIDE_ROWS) {
    const rowEl = doc.createElement("div");
    rowEl.className = "bar-ctrl-row";

    const actionEl = doc.createElement("span");
    actionEl.className = "bar-ctrl-action";
    actionEl.textContent = row.action;
    rowEl.appendChild(actionEl);

    const dotsEl = doc.createElement("span");
    dotsEl.className = "bar-ctrl-dots";
    rowEl.appendChild(dotsEl);

    const keysEl = doc.createElement("span");
    keysEl.className = "bar-ctrl-keys";
    if (useXboxControls) {
      appendInlineHintElements(doc, keysEl, row.xboxTokens, { sizePx: 20 });
    } else {
      for (let i = 0; i < row.keyboardKeys.length; i += 1) {
        if (i > 0) {
          const sep = doc.createElement("span");
          sep.textContent = "/";
          keysEl.appendChild(sep);
        }
        const keyLabel = row.keyboardKeys[i];
        if (keyLabel) {
          keysEl.appendChild(createKeycap(doc, keyLabel));
        }
      }
    }
    rowEl.appendChild(keysEl);
    ctrlListEl.appendChild(rowEl);
  }

  for (const tip of BRAWL_TIPS) {
    const item = doc.createElement("div");
    const titleEl = doc.createElement("div");
    titleEl.className = "bar-tip-title";
    titleEl.style.color = tip.colorHex;
    titleEl.textContent = tip.title;
    item.appendChild(titleEl);

    const bodyEl = doc.createElement("div");
    bodyEl.className = "bar-tip-body";
    if (useXboxControls) {
      appendInlineHintElements(doc, bodyEl, tip.xboxTokens, { sizePx: 18, inline: true });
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
    tipListEl.appendChild(item);
  }
}

/**
 * 1280x720 10-foot Xbox TV DOM HUD & Overlays for Paint the Bar Red.
 * Styled after Paint the Town Red's dark-crimson & black chrome (ref-09) with
 * zero `backdrop-filter: blur(...)` and strict primitive dirty-checking.
 */
export class BarHud {
  private readonly callbacks: BarHudCallbacks;
  private readonly styleEl: HTMLStyleElement | null;
  private readonly root: HTMLDivElement | null;

  // Screen-edge & Playing HUD elements
  private readonly vignetteEl: HTMLDivElement | null = null;
  private readonly gameplayLayer: HTMLDivElement | null = null;
  private readonly aliveCountEl: HTMLDivElement | null = null;
  private readonly clockEl: HTMLDivElement | null = null;
  private readonly brawlBadgeEl: HTMLDivElement | null = null;
  private readonly bossBannerEl: HTMLDivElement | null = null;
  private readonly bossNameEl: HTMLDivElement | null = null;
  private readonly bossHpTextEl: HTMLDivElement | null = null;
  private readonly bossFillEl: HTMLDivElement | null = null;

  private readonly scoreValEl: HTMLDivElement | null = null;
  private readonly comboBadgeEl: HTMLDivElement | null = null;
  private readonly killFeedEl: HTMLDivElement | null = null;
  private readonly toastEl: HTMLDivElement | null = null;

  private readonly crosshairEl: HTMLDivElement | null = null;
  private readonly chargeRingEl: HTMLDivElement | null = null;
  private readonly chargeRingProgressEl: SVGCircleElement | null = null;
  private readonly parryArcEl: HTMLDivElement | null = null;
  private readonly hitConfirmEl: HTMLDivElement | null = null;
  private readonly damageArcEl: HTMLDivElement | null = null;
  private readonly enemyLocatorEl: HTMLDivElement | null = null;
  private readonly pickupPromptEl: HTMLDivElement | null = null;
  private readonly smitePromptEl: HTMLDivElement | null = null;
  private readonly lockPromptBtn: HTMLButtonElement | null = null;

  private readonly hpValEl: HTMLDivElement | null = null;
  private readonly hpFillEl: HTMLDivElement | null = null;
  private readonly staminaFillEl: HTMLDivElement | null = null;
  private readonly kickPipEl: HTMLDivElement | null = null;
  private readonly kickPipFillEl: HTMLDivElement | null = null;
  private readonly rageStatusEl: HTMLDivElement | null = null;
  private readonly rageTrack1El: HTMLDivElement | null = null;
  private readonly rageFill1El: HTMLDivElement | null = null;
  private readonly rageLbl1El: HTMLDivElement | null = null;
  private readonly rageTrack2El: HTMLDivElement | null = null;
  private readonly rageFill2El: HTMLDivElement | null = null;
  private readonly rageLbl2El: HTMLDivElement | null = null;
  private readonly rageTrack3El: HTMLDivElement | null = null;
  private readonly rageFill3El: HTMLDivElement | null = null;
  private readonly rageLbl3El: HTMLDivElement | null = null;

  private readonly weaponKindEl: HTMLSpanElement | null = null;
  private readonly weaponNameEl: HTMLSpanElement | null = null;
  private readonly weaponDurFillEl: HTMLDivElement | null = null;
  private readonly weaponDurTextEl: HTMLSpanElement | null = null;
  private readonly actionHintsEl: HTMLDivElement | null = null;

  // Overlays
  private readonly menuOverlay: HTMLDivElement | null = null;
  private readonly menuEyebrowEl: HTMLDivElement | null = null;
  private readonly menuTaglineEl: HTMLParagraphElement | null = null;
  private readonly menuButtons: HTMLButtonElement[] = [];
  private readonly menuRecordEl: HTMLDivElement | null = null;
  private readonly menuFooterEl: HTMLDivElement | null = null;
  private readonly levelSelectorEl: HTMLDivElement | null = null;
  private readonly levelSwitchHintEl: HTMLDivElement | null = null;
  private readonly levelCardEls = new Map<LevelId, HTMLButtonElement>();
  private readonly levelRecordEls = new Map<LevelId, HTMLDivElement>();
  private readonly menuHowToDrawer: HTMLDivElement | null = null;
  private readonly menuCtrlListEl: HTMLDivElement | null = null;
  private readonly menuTipListEl: HTMLDivElement | null = null;

  private readonly pauseOverlay: HTMLDivElement | null = null;
  private readonly pauseEyebrowEl: HTMLDivElement | null = null;
  private readonly pauseButtons: HTMLButtonElement[] = [];
  private readonly pauseMuteRowEl: HTMLButtonElement | null = null;
  private readonly pauseMutePillEl: HTMLSpanElement | null = null;
  private readonly pauseSensRowEl: HTMLDivElement | null = null;
  private readonly pauseSensValEl: HTMLSpanElement | null = null;
  private readonly pauseFooterEl: HTMLDivElement | null = null;
  private readonly pauseCtrlListEl: HTMLDivElement | null = null;
  private readonly pauseTipListEl: HTMLDivElement | null = null;

  private readonly endOverlay: HTMLDivElement | null = null;
  private readonly endEyebrowEl: HTMLDivElement | null = null;
  private readonly endTitleEl: HTMLHeadingElement | null = null;
  private readonly endRankBadgeEl: HTMLDivElement | null = null;
  private readonly endRankTitleEl: HTMLDivElement | null = null;
  private readonly endScoreTextEl: HTMLSpanElement | null = null;
  private readonly endNewRecordEl: HTMLSpanElement | null = null;
  private readonly endStatKosEl: HTMLDivElement | null = null;
  private readonly endStatTimeEl: HTMLDivElement | null = null;
  private readonly endStatComboEl: HTMLDivElement | null = null;
  private readonly endStatParriesEl: HTMLDivElement | null = null;
  private readonly endStatWeaponsEl: HTMLDivElement | null = null;
  private readonly endStatBestTimeEl: HTMLDivElement | null = null;
  private readonly endButtons: HTMLButtonElement[] = [];
  private readonly endFooterEl: HTMLDivElement | null = null;

  // Live setting state for sensitivity step buttons
  private currentSensitivity = 1.0;

  // Dirty-check primitive caches for zero per-frame DOM & allocation churn
  private lastHiddenForCapture: boolean | null = null;
  private lastMode: GameMode | null = null;
  private lastMenuLevelId: LevelId | null = null;
  private lastMenuSelectedIndex = -1;
  private lastHowToPlayOpen: boolean | null = null;
  private lastMenuRecLevelId: LevelId | null = null;
  private lastMenuRecScore = -1;
  private lastMenuRecTime = -1;
  private lastMenuRecWins = -1;
  private lastMenuRecCombo = -1;
  private readonly lastLevelRecScores: number[] = LEVEL_IDS.map(() => -1);
  private readonly lastLevelRecTimes: number[] = LEVEL_IDS.map(() => -1);
  private readonly lastLevelRecWins: number[] = LEVEL_IDS.map(() => -1);
  private lastMenuInputMode: string | null = null;
  private lastPauseSelectedIndex = -1;
  private lastPauseLevelSig = "";
  private lastPauseInputMode: string | null = null;
  private lastPauseAudioMuted: boolean | null = null;
  private lastPauseSensitivityHundredths = -1;
  private lastEndSelectedIndex = -1;
  private lastEndInputMode: string | null = null;
  private lastEndLevelId: LevelId | null = null;
  private lastEndBannerTitle = "";
  private lastEndVictoryTitle = "";
  private lastEndMode: GameMode | null = null;
  private lastEndRank: RankGrade | null = null;
  private lastEndScore = -1;
  private lastEndNewRecord: boolean | null = null;
  private lastEndKoCount = -1;
  private lastEndTotalPatrons = -1;
  private lastEndElapsedFloor = -1;
  private lastEndMaxCombo = -1;
  private lastEndParryCount = -1;
  private lastEndWeaponKoCount = -1;
  private lastEndBloodSplatterCount = -1;
  private lastEndBestTimeSec = -1;

  private lastRemainingPatrons = -1;
  private lastClockSeconds = -1;
  private lastBrawlLevelId: LevelId | null = null;
  private lastBrawlStatusClass = "";
  private lastBossVisible: boolean | null = null;
  private lastBossLevelId: LevelId | null = null;
  private lastBossName = "";
  private lastBossHp = -1;
  private lastBossMaxHp = -1;
  private lastBossPhase: BossPhase = 1;
  private lastScore = -1;
  private lastCombo = -1;
  private lastKillFeedCount = -1;
  private lastKillFeed0 = "";
  private lastKillFeed1 = "";
  private lastKillFeed2 = "";
  private lastToastTone = "";
  private lastToastText = "";
  private lastCrosshairSig = "";
  private lastChargePct = -1;
  private lastParryArcState = "";
  private lastHitConfirmSig = "";
  private lastDamageArcVisible: boolean | null = null;
  private lastDamageArcDeg = -999;
  private lastDamageArcOpacity = -1;
  private lastLocatorVisible: boolean | null = null;
  private lastLocatorDeg = -999;
  private lastPickupId: string | null | undefined = undefined;
  private lastPickupDetail = "";
  private lastPickupXbox: boolean | null = null;
  private lastPickupMoose: boolean | null = null;
  private lastSmitePromptActive: boolean | null = null;
  private lastSmitePromptTenths = -1;
  private lastSmitePromptXbox: boolean | null = null;
  private lastLockPromptVisible: boolean | null = null;
  private lastHp = -1;
  private lastHpPct = -1;
  private lastLowHp: boolean | null = null;
  private lastStaminaPct = -1;
  private lastKickPipPct = -1;
  private lastKickPipReady: boolean | null = null;
  private lastRageSeg1Pct = -1;
  private lastRageSeg2Pct = -1;
  private lastRageSeg3Pct = -1;
  private lastRageSeg1Lit: boolean | null = null;
  private lastRageSeg2Lit: boolean | null = null;
  private lastRageSeg3Lit: boolean | null = null;
  private lastRageStatusTier: RageStatusTier | null = null;
  private lastRageStatusValue = -1;
  private lastRageXbox: boolean | null = null;
  private lastWeaponId = "";
  private lastWeaponDurability = -1;
  private lastWeaponMaxDurability = -1;
  private lastWeaponAmmo = -1;
  private lastWeaponMaxAmmo = -1;
  private lastWeaponBerserk: boolean | null = null;
  private lastActionHintsMode: string | null = null;
  private lastVignetteShadow = "";
  private lastVignetteOpacityHundredths = -1;

  private disposed = false;

  constructor(container: HTMLElement, callbacks: BarHudCallbacks = {}) {
    this.callbacks = callbacks;

    const doc = container.ownerDocument;
    if (typeof container.appendChild !== "function") {
      this.styleEl = null;
      this.root = null;
      return;
    }

    // Headless unit test stubs may return plain objects lacking classList/appendChild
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
    root.className = "bar-hud-root";
    root.dataset["barHud"] = "true";
    container.appendChild(root);
    this.root = root;

    // 1. Screen-edge Vignette
    const vignette = doc.createElement("div");
    vignette.className = "bar-vignette";
    root.appendChild(vignette);
    this.vignetteEl = vignette;

    // 2. Gameplay HUD Layer
    const gameplayLayer = doc.createElement("div");
    gameplayLayer.dataset["hudLayer"] = "playing";
    root.appendChild(gameplayLayer);
    this.gameplayLayer = gameplayLayer;

    // Top-Left: Remaining enemies, brawl status & boss banner
    const topLeft = doc.createElement("div");
    topLeft.className = "bar-top-left";

    const statusCard = doc.createElement("div");
    statusCard.className = "bar-panel bar-status-card";
    const statusRow = doc.createElement("div");
    statusRow.className = "bar-status-row";
    const aliveCountEl = doc.createElement("div");
    aliveCountEl.className = "bar-alive-count";
    aliveCountEl.dataset["hudField"] = "alive";
    const clockEl = doc.createElement("div");
    clockEl.className = "bar-clock";
    clockEl.dataset["hudField"] = "clock";
    statusRow.appendChild(aliveCountEl);
    statusRow.appendChild(clockEl);
    const brawlBadgeEl = doc.createElement("div");
    brawlBadgeEl.className = "bar-brawl-badge";
    brawlBadgeEl.dataset["hudField"] = "brawl-status";
    statusCard.appendChild(statusRow);
    statusCard.appendChild(brawlBadgeEl);
    topLeft.appendChild(statusCard);

    const bossBanner = doc.createElement("div");
    bossBanner.className = "bar-boss-banner";
    bossBanner.dataset["hudField"] = "boss-banner";
    const bossHeader = doc.createElement("div");
    bossHeader.className = "bar-boss-header";
    const bossNameEl = doc.createElement("div");
    bossNameEl.className = "bar-boss-name";
    const bossHpTextEl = doc.createElement("div");
    bossHpTextEl.className = "bar-boss-hp-text";
    bossHeader.appendChild(bossNameEl);
    bossHeader.appendChild(bossHpTextEl);
    const bossTrack = doc.createElement("div");
    bossTrack.className = "bar-boss-track";
    const bossFillEl = doc.createElement("div");
    bossFillEl.className = "bar-boss-fill";
    bossTrack.appendChild(bossFillEl);
    bossBanner.appendChild(bossHeader);
    bossBanner.appendChild(bossTrack);
    topLeft.appendChild(bossBanner);

    gameplayLayer.appendChild(topLeft);
    this.aliveCountEl = aliveCountEl;
    this.clockEl = clockEl;
    this.brawlBadgeEl = brawlBadgeEl;
    this.bossBannerEl = bossBanner;
    this.bossNameEl = bossNameEl;
    this.bossHpTextEl = bossHpTextEl;
    this.bossFillEl = bossFillEl;

    // Top-Right: Score, Combo & Kill Feed
    const topRight = doc.createElement("div");
    topRight.className = "bar-top-right";

    const scoreCard = doc.createElement("div");
    scoreCard.className = "bar-panel bar-score-card";
    const scoreKicker = doc.createElement("div");
    scoreKicker.className = "bar-score-kicker";
    scoreKicker.textContent = "BRAWL SCORE";
    const scoreValEl = doc.createElement("div");
    scoreValEl.className = "bar-score-val";
    scoreValEl.dataset["hudField"] = "score";
    const comboBadgeEl = doc.createElement("div");
    comboBadgeEl.className = "bar-combo-badge";
    comboBadgeEl.dataset["hudField"] = "combo";
    scoreCard.appendChild(scoreKicker);
    scoreCard.appendChild(scoreValEl);
    scoreCard.appendChild(comboBadgeEl);
    topRight.appendChild(scoreCard);

    const killFeedEl = doc.createElement("div");
    killFeedEl.className = "bar-killfeed";
    killFeedEl.dataset["hudField"] = "killfeed";
    topRight.appendChild(killFeedEl);

    gameplayLayer.appendChild(topRight);
    this.scoreValEl = scoreValEl;
    this.comboBadgeEl = comboBadgeEl;
    this.killFeedEl = killFeedEl;

    // Top-Center Toast & Zero-Overlap Pointer-Lock Prompt (top: 66px)
    const toastEl = doc.createElement("div");
    toastEl.className = "bar-toast";
    toastEl.dataset["hudField"] = "toast";
    gameplayLayer.appendChild(toastEl);
    this.toastEl = toastEl;

    const lockPromptBtn = doc.createElement("button");
    lockPromptBtn.type = "button";
    lockPromptBtn.tabIndex = -1;
    lockPromptBtn.className = "bar-lock-prompt";
    lockPromptBtn.dataset["hudField"] = "pointer-lock-prompt";
    lockPromptBtn.textContent = "Click canvas to lock mouse • Esc to pause";
    lockPromptBtn.addEventListener("mousedown", (e) => {
      if (e.button !== 0) {
        return;
      }
      e.stopPropagation();
      this.callbacks.onPointerLockMouseDown?.();
    });
    lockPromptBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.callbacks.onPointerLockRequest?.();
    });
    gameplayLayer.appendChild(lockPromptBtn);
    this.lockPromptBtn = lockPromptBtn;

    // Center Reactive Reticle Cluster (Crosshair, Charge Ring, Parry Arc, Hit Confirm, Damage Arc, Locator)
    const damageArcEl = doc.createElement("div");
    damageArcEl.className = "bar-damage-arc";
    damageArcEl.dataset["hudField"] = "damage-arc";
    gameplayLayer.appendChild(damageArcEl);
    this.damageArcEl = damageArcEl;

    const enemyLocatorEl = doc.createElement("div");
    enemyLocatorEl.className = "bar-enemy-locator";
    enemyLocatorEl.dataset["hudField"] = "enemy-locator";
    const locatorArrow = doc.createElement("div");
    locatorArrow.className = "bar-enemy-locator-arrow";
    enemyLocatorEl.appendChild(locatorArrow);
    gameplayLayer.appendChild(enemyLocatorEl);
    this.enemyLocatorEl = enemyLocatorEl;

    const chargeRingEl = doc.createElement("div");
    chargeRingEl.className = "bar-charge-ring";
    chargeRingEl.dataset["hudField"] = "charge-ring";
    if (typeof doc.createElementNS === "function") {
      const svg = doc.createElementNS(SVG_NS, "svg");
      svg.setAttribute("viewBox", "0 0 54 54");
      svg.setAttribute("width", "54");
      svg.setAttribute("height", "54");

      const trackCircle = doc.createElementNS(SVG_NS, "circle");
      trackCircle.setAttribute("cx", "27");
      trackCircle.setAttribute("cy", "27");
      trackCircle.setAttribute("r", String(CHARGE_RING_RADIUS));
      trackCircle.setAttribute("fill", "none");
      trackCircle.setAttribute("stroke", "rgba(250, 204, 21, 0.14)");
      trackCircle.setAttribute("stroke-width", "5");

      const progressCircle = doc.createElementNS(SVG_NS, "circle");
      progressCircle.setAttribute("cx", "27");
      progressCircle.setAttribute("cy", "27");
      progressCircle.setAttribute("r", String(CHARGE_RING_RADIUS));
      progressCircle.setAttribute("fill", "none");
      progressCircle.setAttribute("stroke", "#facc15");
      progressCircle.setAttribute("stroke-width", "5");
      progressCircle.setAttribute("stroke-dasharray", String(CHARGE_RING_CIRCUMFERENCE));
      progressCircle.setAttribute("stroke-dashoffset", String(CHARGE_RING_CIRCUMFERENCE));
      progressCircle.dataset["hudField"] = "charge-ring-progress";

      svg.appendChild(trackCircle);
      svg.appendChild(progressCircle);
      chargeRingEl.appendChild(svg);
      this.chargeRingProgressEl = progressCircle;
    }
    gameplayLayer.appendChild(chargeRingEl);
    this.chargeRingEl = chargeRingEl;

    const parryArcEl = doc.createElement("div");
    parryArcEl.className = "bar-parry-arc";
    parryArcEl.dataset["hudField"] = "parry-arc";
    gameplayLayer.appendChild(parryArcEl);
    this.parryArcEl = parryArcEl;

    const hitConfirmEl = doc.createElement("div");
    hitConfirmEl.className = "bar-hit-confirm";
    hitConfirmEl.dataset["hudField"] = "hit-confirm";
    for (const cls of ["t1", "t2", "t3", "t4"]) {
      const tick = doc.createElement("div");
      tick.className = `bar-hit-tick ${cls}`;
      hitConfirmEl.appendChild(tick);
    }
    gameplayLayer.appendChild(hitConfirmEl);
    this.hitConfirmEl = hitConfirmEl;

    const crosshairEl = doc.createElement("div");
    crosshairEl.className = "bar-crosshair";
    crosshairEl.dataset["hudField"] = "crosshair";
    gameplayLayer.appendChild(crosshairEl);
    this.crosshairEl = crosshairEl;

    const pickupPromptEl = doc.createElement("div");
    pickupPromptEl.className = "bar-pickup-prompt";
    pickupPromptEl.dataset["hudField"] = "pickup-prompt";
    gameplayLayer.appendChild(pickupPromptEl);
    this.pickupPromptEl = pickupPromptEl;

    const smitePromptEl = doc.createElement("div");
    smitePromptEl.className = "bar-smite-prompt";
    smitePromptEl.dataset["hudField"] = "smite-prompt";
    gameplayLayer.appendChild(smitePromptEl);
    this.smitePromptEl = smitePromptEl;

    // Bottom-Left: Health, Stamina, KO Kick Pip & 3-Segment Rage
    const bottomLeft = doc.createElement("div");
    bottomLeft.className = "bar-panel bar-bottom-left";

    const hpHeader = doc.createElement("div");
    hpHeader.className = "bar-meter-header";
    const hpLabel = doc.createElement("div");
    hpLabel.className = "bar-meter-label";
    hpLabel.textContent = "HEALTH";
    const hpValEl = doc.createElement("div");
    hpValEl.className = "bar-meter-val";
    hpValEl.dataset["hudField"] = "hp";
    hpHeader.appendChild(hpLabel);
    hpHeader.appendChild(hpValEl);

    const hpTrack = doc.createElement("div");
    hpTrack.className = "bar-hp-track";
    const hpFillEl = doc.createElement("div");
    hpFillEl.className = "bar-hp-fill";
    hpTrack.appendChild(hpFillEl);

    const submeterRow = doc.createElement("div");
    submeterRow.className = "bar-submeter-row";
    const staminaWrap = doc.createElement("div");
    staminaWrap.className = "bar-stamina-wrap";
    const staminaLbl = doc.createElement("div");
    staminaLbl.className = "bar-stamina-lbl";
    staminaLbl.textContent = "STAMINA";
    const staminaTrack = doc.createElement("div");
    staminaTrack.className = "bar-stamina-track";
    const staminaFillEl = doc.createElement("div");
    staminaFillEl.className = "bar-stamina-fill";
    staminaTrack.appendChild(staminaFillEl);
    staminaWrap.appendChild(staminaLbl);
    staminaWrap.appendChild(staminaTrack);

    const kickPipEl = doc.createElement("div");
    kickPipEl.className = "bar-kick-pip";
    kickPipEl.dataset["hudField"] = "ko-kick-pip";
    const kickPipLbl = doc.createElement("div");
    kickPipLbl.className = "bar-kick-pip-lbl";
    kickPipLbl.textContent = "KO KICK";
    const kickPipTrack = doc.createElement("div");
    kickPipTrack.className = "bar-kick-pip-track";
    const kickPipFillEl = doc.createElement("div");
    kickPipFillEl.className = "bar-kick-pip-fill";
    kickPipTrack.appendChild(kickPipFillEl);
    kickPipEl.appendChild(kickPipLbl);
    kickPipEl.appendChild(kickPipTrack);

    submeterRow.appendChild(staminaWrap);
    submeterRow.appendChild(kickPipEl);

    const rageSection = doc.createElement("div");
    rageSection.className = "bar-rage-section";
    const rageHeader = doc.createElement("div");
    rageHeader.className = "bar-rage-header";
    const rageTitle = doc.createElement("div");
    rageTitle.className = "bar-meter-label";
    rageTitle.textContent = "RAGE POWER";
    const rageStatusEl = doc.createElement("div");
    rageStatusEl.className = "bar-rage-status";
    rageStatusEl.dataset["hudField"] = "rage-status";
    rageHeader.appendChild(rageTitle);
    rageHeader.appendChild(rageStatusEl);

    const rageSegments = doc.createElement("div");
    rageSegments.className = "bar-rage-segments";
    rageSegments.dataset["hudField"] = "rage-segments";

    const makeRageSeg = (tier: string, label: string) => {
      const wrap = doc.createElement("div");
      wrap.className = "bar-rage-seg";
      wrap.dataset["rageTier"] = tier;
      const track = doc.createElement("div");
      track.className = "bar-rage-track";
      const fill = doc.createElement("div");
      fill.className = "bar-rage-fill";
      track.appendChild(fill);
      const lbl = doc.createElement("div");
      lbl.className = "bar-rage-seg-lbl";
      lbl.textContent = label;
      wrap.appendChild(track);
      wrap.appendChild(lbl);
      rageSegments.appendChild(wrap);
      return { track, fill, lbl };
    };
    const seg1 = makeRageSeg("shockwave", "SHOCKWAVE");
    const seg2 = makeRageSeg("berserk", "BERSERK");
    const seg3 = makeRageSeg("smite", "SMITE");

    rageSection.appendChild(rageHeader);
    rageSection.appendChild(rageSegments);

    bottomLeft.appendChild(hpHeader);
    bottomLeft.appendChild(hpTrack);
    bottomLeft.appendChild(submeterRow);
    bottomLeft.appendChild(rageSection);
    gameplayLayer.appendChild(bottomLeft);

    this.hpValEl = hpValEl;
    this.hpFillEl = hpFillEl;
    this.staminaFillEl = staminaFillEl;
    this.kickPipEl = kickPipEl;
    this.kickPipFillEl = kickPipFillEl;
    this.rageStatusEl = rageStatusEl;
    this.rageTrack1El = seg1.track;
    this.rageFill1El = seg1.fill;
    this.rageLbl1El = seg1.lbl;
    this.rageTrack2El = seg2.track;
    this.rageFill2El = seg2.fill;
    this.rageLbl2El = seg2.lbl;
    this.rageTrack3El = seg3.track;
    this.rageFill3El = seg3.fill;
    this.rageLbl3El = seg3.lbl;

    // Bottom-Right: Equipped Weapon Card & Compact Action Hints
    const bottomRight = doc.createElement("div");
    bottomRight.className = "bar-bottom-right";

    const weaponCard = doc.createElement("div");
    weaponCard.className = "bar-panel bar-weapon-card";
    const weaponTop = doc.createElement("div");
    weaponTop.className = "bar-weapon-top";
    const weaponKindEl = doc.createElement("span");
    weaponKindEl.className = "bar-weapon-kind";
    weaponKindEl.dataset["hudField"] = "weapon-kind";
    const weaponNameEl = doc.createElement("span");
    weaponNameEl.className = "bar-weapon-name";
    weaponNameEl.dataset["hudField"] = "weapon-name";
    weaponTop.appendChild(weaponKindEl);
    weaponTop.appendChild(weaponNameEl);

    const weaponDurRow = doc.createElement("div");
    weaponDurRow.className = "bar-weapon-dur-row";
    const weaponDurTrack = doc.createElement("div");
    weaponDurTrack.className = "bar-weapon-dur-track";
    const weaponDurFillEl = doc.createElement("div");
    weaponDurFillEl.className = "bar-weapon-dur-fill";
    weaponDurTrack.appendChild(weaponDurFillEl);
    const weaponDurTextEl = doc.createElement("span");
    weaponDurTextEl.className = "bar-weapon-dur-text";
    weaponDurTextEl.dataset["hudField"] = "weapon-durability";
    weaponDurRow.appendChild(weaponDurTrack);
    weaponDurRow.appendChild(weaponDurTextEl);

    weaponCard.appendChild(weaponTop);
    weaponCard.appendChild(weaponDurRow);
    bottomRight.appendChild(weaponCard);

    const actionHintsEl = doc.createElement("div");
    actionHintsEl.className = "bar-action-hints";
    actionHintsEl.dataset["hudField"] = "action-hints";
    bottomRight.appendChild(actionHintsEl);

    gameplayLayer.appendChild(bottomRight);
    this.weaponKindEl = weaponKindEl;
    this.weaponNameEl = weaponNameEl;
    this.weaponDurFillEl = weaponDurFillEl;
    this.weaponDurTextEl = weaponDurTextEl;
    this.actionHintsEl = actionHintsEl;

    // 3. Title / Main Menu Overlay
    const menuOverlay = doc.createElement("div");
    menuOverlay.className = "bar-overlay menu-backdrop";
    menuOverlay.dataset["overlay"] = "menu";

    const menuShell = doc.createElement("div");
    menuShell.className = "bar-menu-shell";

    const menuLeft = doc.createElement("div");
    menuLeft.className = "bar-menu-left";

    const titleGroup = doc.createElement("div");
    const menuEyebrow = doc.createElement("div");
    menuEyebrow.className = "bar-eyebrow";
    menuEyebrow.dataset["hudField"] = "menu-eyebrow";
    menuEyebrow.textContent = "RED DEVIL BIKER BAR • 1970s";
    const menuTitle = doc.createElement("h1");
    menuTitle.className = "bar-title";
    menuTitle.textContent = GAME_TITLE.toUpperCase();
    const menuTagline = doc.createElement("p");
    menuTagline.className = "bar-tagline";
    menuTagline.dataset["hudField"] = "menu-tagline";
    menuTagline.textContent = "Punch first. Ask questions never.";
    const menuRecordEl = doc.createElement("div");
    menuRecordEl.className = "bar-record-strip";
    menuRecordEl.dataset["hudField"] = "best-record";
    titleGroup.appendChild(menuEyebrow);
    titleGroup.appendChild(menuTitle);
    titleGroup.appendChild(menuTagline);
    titleGroup.appendChild(menuRecordEl);

    const menuList = doc.createElement("div");
    menuList.className = "bar-sidebar-menu";
    const menuDefs: readonly { readonly id: MenuOptionId; readonly label: string }[] = [
      { id: "start", label: "START BRAWL" },
      { id: "how-to-play", label: "HOW TO PLAY" },
      { id: "launcher", label: "EXIT TO LAUNCHER" },
    ];
    for (let i = 0; i < menuDefs.length; i += 1) {
      const def = menuDefs[i];
      if (!def) continue;
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "bar-sidebar-btn";
      btn.dataset["menuOption"] = def.id;
      btn.textContent = def.label;
      btn.addEventListener("mouseenter", () => {
        this.callbacks.onHoverMenuOption?.(i);
      });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.callbacks.onSelectMenuOption?.(def.id);
      });
      menuList.appendChild(btn);
      this.menuButtons.push(btn);
    }

    const menuFooterEl = doc.createElement("div");
    menuFooterEl.className = "bar-menu-footer";
    menuFooterEl.dataset["hudField"] = "menu-footer";

    menuLeft.appendChild(titleGroup);
    menuLeft.appendChild(menuList);
    menuLeft.appendChild(menuFooterEl);
    menuShell.appendChild(menuLeft);

    // Bottom-Right Scenario Selector Strip (3 clickable ref-09 cards w/ custom SVG thumbnails)
    const levelSelectorEl = doc.createElement("div");
    levelSelectorEl.className = "bar-level-selector visible";
    levelSelectorEl.dataset["levelSelector"] = "true";

    const levelSelectorHeader = doc.createElement("div");
    levelSelectorHeader.className = "bar-level-selector-header";
    const levelSelectorTitle = doc.createElement("div");
    levelSelectorTitle.className = "bar-level-selector-title";
    levelSelectorTitle.textContent = "SELECT SCENARIO";
    const levelSwitchHintEl = doc.createElement("div");
    levelSwitchHintEl.className = "bar-level-switch-hint";
    levelSwitchHintEl.dataset["hudField"] = "level-switch-hint";
    levelSelectorHeader.appendChild(levelSelectorTitle);
    levelSelectorHeader.appendChild(levelSwitchHintEl);

    const levelGrid = doc.createElement("div");
    levelGrid.className = "bar-level-grid";

    for (const levelId of LEVEL_IDS) {
      const def = getLevelDefinition(levelId);
      const card = doc.createElement("button");
      card.type = "button";
      card.tabIndex = -1;
      card.className = "bar-level-card";
      card.dataset["levelCard"] = levelId;

      const thumb = doc.createElement("img");
      thumb.className = "bar-level-card-art";
      thumb.src = LEVEL_THUMBNAIL_URIS[levelId];
      thumb.alt = def.title;
      thumb.draggable = false;
      thumb.dataset["levelThumb"] = levelId;

      const banner = doc.createElement("div");
      banner.className = "bar-level-card-banner";
      const titleSpan = doc.createElement("span");
      titleSpan.className = "bar-level-card-title";
      titleSpan.textContent = def.shortName;
      const eraSpan = doc.createElement("span");
      eraSpan.className = "bar-level-card-era";
      eraSpan.textContent = LEVEL_ERA_BADGES[levelId];
      banner.appendChild(titleSpan);
      banner.appendChild(eraSpan);

      const body = doc.createElement("div");
      body.className = "bar-level-card-body";
      const meta = doc.createElement("div");
      meta.className = "bar-level-card-meta";
      meta.dataset["levelMeta"] = levelId;
      meta.textContent = `${String(def.patrons.length)} FOES • ${def.bossName.toUpperCase()}`;
      const recBadge = doc.createElement("div");
      recBadge.className = "bar-level-card-record";
      recBadge.dataset["levelRecord"] = levelId;
      recBadge.textContent = "UNPLAYED";
      body.appendChild(meta);
      body.appendChild(recBadge);

      const accent = doc.createElement("div");
      accent.className = "bar-level-card-accent";
      accent.style.background = def.accentHex;

      card.appendChild(thumb);
      card.appendChild(banner);
      card.appendChild(body);
      card.appendChild(accent);

      card.addEventListener("click", (e) => {
        e.stopPropagation();
        this.callbacks.onSelectLevel?.(levelId);
      });

      levelGrid.appendChild(card);
      this.levelCardEls.set(levelId, card);
      this.levelRecordEls.set(levelId, recBadge);
    }

    levelSelectorEl.appendChild(levelSelectorHeader);
    levelSelectorEl.appendChild(levelGrid);
    menuShell.appendChild(levelSelectorEl);

    // Optional right-side How-To-Play drawer on main menu
    const menuHowToDrawer = doc.createElement("div");
    menuHowToDrawer.className = "bar-howto-drawer";
    menuHowToDrawer.dataset["hudField"] = "how-to-play-drawer";

    const menuCtrlCard = doc.createElement("div");
    menuCtrlCard.className = "bar-guide-card";
    const menuCtrlHeading = doc.createElement("div");
    menuCtrlHeading.className = "bar-guide-heading";
    menuCtrlHeading.textContent = "CONTROLS";
    const menuCtrlListEl = doc.createElement("div");
    menuCtrlListEl.className = "bar-ctrl-list";
    menuCtrlCard.appendChild(menuCtrlHeading);
    menuCtrlCard.appendChild(menuCtrlListEl);

    const menuTipCard = doc.createElement("div");
    menuTipCard.className = "bar-guide-card";
    const menuTipHeading = doc.createElement("div");
    menuTipHeading.className = "bar-guide-heading tips";
    menuTipHeading.textContent = "BAR BRAWL TIPS";
    const menuTipListEl = doc.createElement("div");
    menuTipListEl.className = "bar-tip-list";
    menuTipCard.appendChild(menuTipHeading);
    menuTipCard.appendChild(menuTipListEl);

    menuHowToDrawer.appendChild(menuCtrlCard);
    menuHowToDrawer.appendChild(menuTipCard);
    menuShell.appendChild(menuHowToDrawer);

    menuOverlay.appendChild(menuShell);
    root.appendChild(menuOverlay);
    this.menuOverlay = menuOverlay;
    this.menuEyebrowEl = menuEyebrow;
    this.menuTaglineEl = menuTagline;
    this.menuRecordEl = menuRecordEl;
    this.menuFooterEl = menuFooterEl;
    this.levelSelectorEl = levelSelectorEl;
    this.levelSwitchHintEl = levelSwitchHintEl;
    this.menuHowToDrawer = menuHowToDrawer;
    this.menuCtrlListEl = menuCtrlListEl;
    this.menuTipListEl = menuTipListEl;

    // 4. Pause Overlay (w/ Audio Mute Toggle, Look Sensitivity & Nav Footer)
    const pauseOverlay = doc.createElement("div");
    pauseOverlay.className = "bar-overlay pause-backdrop";
    pauseOverlay.dataset["overlay"] = "paused";

    const pauseShell = doc.createElement("div");
    pauseShell.className = "bar-pause-shell";

    const pauseLeft = doc.createElement("div");
    pauseLeft.className = "bar-pause-left";

    const pauseHeader = doc.createElement("div");
    const pauseEyebrow = doc.createElement("div");
    pauseEyebrow.className = "bar-eyebrow";
    pauseEyebrow.dataset["hudField"] = "pause-eyebrow";
    pauseEyebrow.textContent = "RED DEVIL BIKER BAR";
    const pauseTitle = doc.createElement("h2");
    pauseTitle.className = "bar-title";
    pauseTitle.textContent = "PAUSED";
    pauseHeader.appendChild(pauseEyebrow);
    pauseHeader.appendChild(pauseTitle);

    const pauseMenuList = doc.createElement("div");
    pauseMenuList.className = "bar-sidebar-menu";
    const pauseDefs: readonly { readonly id: PauseOptionId; readonly label: string }[] = [
      { id: "resume", label: "RESUME" },
      { id: "restart", label: "RESTART BRAWL" },
      { id: "launcher", label: "EXIT TO LAUNCHER" },
    ];
    for (let i = 0; i < pauseDefs.length; i += 1) {
      const def = pauseDefs[i];
      if (!def) continue;
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "bar-sidebar-btn";
      btn.dataset["pauseOption"] = def.id;
      btn.textContent = def.label;
      btn.addEventListener("mouseenter", () => {
        this.callbacks.onHoverPauseOption?.(i);
      });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.callbacks.onSelectPauseOption?.(def.id);
      });
      pauseMenuList.appendChild(btn);
      this.pauseButtons.push(btn);
    }

    // Pause Settings Panel (Row 3 = Audio Mute, Row 4 = Look Sensitivity 0.5x–2.0x)
    const pauseSettings = doc.createElement("div");
    pauseSettings.className = "bar-pause-settings";

    const pauseMuteRowEl = doc.createElement("button");
    pauseMuteRowEl.type = "button";
    pauseMuteRowEl.tabIndex = -1;
    pauseMuteRowEl.className = "bar-setting-row";
    pauseMuteRowEl.dataset["pauseControl"] = "audio-mute";
    const muteLabel = doc.createElement("span");
    muteLabel.className = "bar-setting-label";
    muteLabel.textContent = "AUDIO";
    const pauseMutePillEl = doc.createElement("span");
    pauseMutePillEl.className = "bar-setting-pill";
    pauseMutePillEl.dataset["hudField"] = "audio-mute-status";
    pauseMutePillEl.textContent = "ON";
    pauseMuteRowEl.appendChild(muteLabel);
    pauseMuteRowEl.appendChild(pauseMutePillEl);
    pauseMuteRowEl.addEventListener("mouseenter", () => {
      this.callbacks.onHoverPauseOption?.(3);
    });
    pauseMuteRowEl.addEventListener("click", (e) => {
      e.stopPropagation();
      this.callbacks.onHoverPauseOption?.(3);
      this.callbacks.onToggleMute?.();
    });

    const pauseSensRowEl = doc.createElement("div");
    pauseSensRowEl.className = "bar-setting-row";
    pauseSensRowEl.dataset["pauseControl"] = "look-sensitivity";
    pauseSensRowEl.addEventListener("mouseenter", () => {
      this.callbacks.onHoverPauseOption?.(4);
    });
    const sensLabel = doc.createElement("span");
    sensLabel.className = "bar-setting-label";
    sensLabel.textContent = "LOOK SENS";
    const sensControls = doc.createElement("div");
    sensControls.className = "bar-sens-controls";

    const sensDecBtn = doc.createElement("button");
    sensDecBtn.type = "button";
    sensDecBtn.tabIndex = -1;
    sensDecBtn.className = "bar-sens-btn";
    sensDecBtn.dataset["sensitivityStep"] = "down";
    sensDecBtn.textContent = "-";
    sensDecBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.callbacks.onHoverPauseOption?.(4);
      const next = clampLookSensitivity(this.currentSensitivity - LOOK_SENSITIVITY_STEP);
      this.callbacks.onChangeSensitivity?.(next);
    });

    const pauseSensValEl = doc.createElement("span");
    pauseSensValEl.className = "bar-sens-val";
    pauseSensValEl.dataset["hudField"] = "look-sensitivity-val";
    pauseSensValEl.textContent = "1.00×";

    const sensIncBtn = doc.createElement("button");
    sensIncBtn.type = "button";
    sensIncBtn.tabIndex = -1;
    sensIncBtn.className = "bar-sens-btn";
    sensIncBtn.dataset["sensitivityStep"] = "up";
    sensIncBtn.textContent = "+";
    sensIncBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.callbacks.onHoverPauseOption?.(4);
      const next = clampLookSensitivity(this.currentSensitivity + LOOK_SENSITIVITY_STEP);
      this.callbacks.onChangeSensitivity?.(next);
    });

    sensControls.appendChild(sensDecBtn);
    sensControls.appendChild(pauseSensValEl);
    sensControls.appendChild(sensIncBtn);
    pauseSensRowEl.appendChild(sensLabel);
    pauseSensRowEl.appendChild(sensControls);

    pauseSettings.appendChild(pauseMuteRowEl);
    pauseSettings.appendChild(pauseSensRowEl);

    const pauseFooterEl = doc.createElement("div");
    pauseFooterEl.className = "bar-menu-footer";
    pauseFooterEl.dataset["hudField"] = "pause-footer";

    pauseLeft.appendChild(pauseHeader);
    pauseLeft.appendChild(pauseMenuList);
    pauseLeft.appendChild(pauseSettings);
    pauseLeft.appendChild(pauseFooterEl);
    pauseShell.appendChild(pauseLeft);

    const pauseGuide = doc.createElement("div");
    pauseGuide.className = "bar-pause-guide";

    const pauseCtrlCard = doc.createElement("div");
    pauseCtrlCard.className = "bar-guide-card";
    const pauseCtrlHeading = doc.createElement("div");
    pauseCtrlHeading.className = "bar-guide-heading";
    pauseCtrlHeading.textContent = "CONTROLS";
    const pauseCtrlListEl = doc.createElement("div");
    pauseCtrlListEl.className = "bar-ctrl-list";
    pauseCtrlListEl.dataset["pauseControls"] = "true";
    pauseCtrlCard.appendChild(pauseCtrlHeading);
    pauseCtrlCard.appendChild(pauseCtrlListEl);

    const pauseTipCard = doc.createElement("div");
    pauseTipCard.className = "bar-guide-card";
    const pauseTipHeading = doc.createElement("div");
    pauseTipHeading.className = "bar-guide-heading tips";
    pauseTipHeading.textContent = "HOW TO BRAWL";
    const pauseTipListEl = doc.createElement("div");
    pauseTipListEl.className = "bar-tip-list";
    pauseTipCard.appendChild(pauseTipHeading);
    pauseTipCard.appendChild(pauseTipListEl);

    pauseGuide.appendChild(pauseCtrlCard);
    pauseGuide.appendChild(pauseTipCard);
    pauseShell.appendChild(pauseGuide);
    pauseOverlay.appendChild(pauseShell);
    root.appendChild(pauseOverlay);
    this.pauseOverlay = pauseOverlay;
    this.pauseEyebrowEl = pauseEyebrow;
    this.pauseMuteRowEl = pauseMuteRowEl;
    this.pauseMutePillEl = pauseMutePillEl;
    this.pauseSensRowEl = pauseSensRowEl;
    this.pauseSensValEl = pauseSensValEl;
    this.pauseFooterEl = pauseFooterEl;
    this.pauseCtrlListEl = pauseCtrlListEl;
    this.pauseTipListEl = pauseTipListEl;

    // 5. Victory / Defeat End Overlay
    const endOverlay = doc.createElement("div");
    endOverlay.className = "bar-overlay";
    endOverlay.dataset["overlay"] = "end";

    const endCard = doc.createElement("div");
    endCard.className = "bar-end-card";

    const endEyebrowEl = doc.createElement("div");
    endEyebrowEl.className = "bar-eyebrow";
    endEyebrowEl.dataset["hudField"] = "end-eyebrow";
    const endTitleEl = doc.createElement("h2");
    endTitleEl.className = "bar-end-title";
    endTitleEl.dataset["hudField"] = "end-title";

    const rankBanner = doc.createElement("div");
    rankBanner.className = "bar-rank-banner";
    const endRankBadgeEl = doc.createElement("div");
    endRankBadgeEl.className = "bar-rank-badge";
    endRankBadgeEl.dataset["hudField"] = "end-rank";
    const rankDetails = doc.createElement("div");
    rankDetails.className = "bar-rank-details";
    const endRankTitleEl = doc.createElement("div");
    endRankTitleEl.className = "bar-rank-title";
    const rankScoreWrap = doc.createElement("div");
    rankScoreWrap.className = "bar-rank-score";
    const endScoreTextEl = doc.createElement("span");
    const endNewRecordEl = doc.createElement("span");
    endNewRecordEl.className = "bar-new-record";
    endNewRecordEl.textContent = "NEW RECORD";
    rankScoreWrap.appendChild(endScoreTextEl);
    rankScoreWrap.appendChild(endNewRecordEl);
    rankDetails.appendChild(endRankTitleEl);
    rankDetails.appendChild(rankScoreWrap);
    rankBanner.appendChild(endRankBadgeEl);
    rankBanner.appendChild(rankDetails);

    const statsGrid = doc.createElement("div");
    statsGrid.className = "bar-stats-grid";
    const makeStatBox = (label: string): HTMLDivElement => {
      const box = doc.createElement("div");
      box.className = "bar-stat-box";
      const val = doc.createElement("div");
      val.className = "bar-stat-val";
      const lbl = doc.createElement("div");
      lbl.className = "bar-stat-lbl";
      lbl.textContent = label;
      box.appendChild(val);
      box.appendChild(lbl);
      statsGrid.appendChild(box);
      return val;
    };
    this.endStatKosEl = makeStatBox("PATRONS KO'D");
    this.endStatTimeEl = makeStatBox("BRAWL TIME");
    this.endStatComboEl = makeStatBox("BEST COMBO");
    this.endStatParriesEl = makeStatBox("PARRIES");
    this.endStatWeaponsEl = makeStatBox("WEAPON KOS / SPLATTERS");
    this.endStatBestTimeEl = makeStatBox("BEST TIME");

    const endBtnRow = doc.createElement("div");
    endBtnRow.className = "bar-end-btn-row";
    const endDefs: readonly { readonly id: EndOptionId; readonly label: string }[] = [
      { id: "restart", label: "PLAY AGAIN" },
      { id: "menu", label: "SELECT LEVEL" },
      { id: "launcher", label: "EXIT TO LAUNCHER" },
    ];
    for (let i = 0; i < endDefs.length; i += 1) {
      const def = endDefs[i];
      if (!def) continue;
      const btn = doc.createElement("button");
      btn.type = "button";
      btn.tabIndex = -1;
      btn.className = "bar-end-btn";
      btn.dataset["endOption"] = def.id;
      btn.textContent = def.label;
      btn.addEventListener("mouseenter", () => {
        this.callbacks.onHoverEndOption?.(i);
      });
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.callbacks.onSelectEndOption?.(def.id);
      });
      endBtnRow.appendChild(btn);
      this.endButtons.push(btn);
    }

    const endFooterEl = doc.createElement("div");
    endFooterEl.className = "bar-end-footer";
    endFooterEl.dataset["hudField"] = "end-footer";

    endCard.appendChild(endEyebrowEl);
    endCard.appendChild(endTitleEl);
    endCard.appendChild(rankBanner);
    endCard.appendChild(statsGrid);
    endCard.appendChild(endBtnRow);
    endCard.appendChild(endFooterEl);
    endOverlay.appendChild(endCard);
    root.appendChild(endOverlay);

    this.endOverlay = endOverlay;
    this.endEyebrowEl = endEyebrowEl;
    this.endTitleEl = endTitleEl;
    this.endRankBadgeEl = endRankBadgeEl;
    this.endRankTitleEl = endRankTitleEl;
    this.endScoreTextEl = endScoreTextEl;
    this.endNewRecordEl = endNewRecordEl;
    this.endFooterEl = endFooterEl;
  }

  resize(fittedWidth: number, fittedHeight: number): void {
    if (!this.root) {
      return;
    }
    const scaleX = fittedWidth / LOGICAL_W;
    const scaleY = fittedHeight / LOGICAL_H;
    const scale = Math.max(0.25, Math.min(scaleX, scaleY));
    this.root.style.transform = `translate(-50%, -50%) scale(${String(scale)})`;
  }

  update(input: BarHudInput): void {
    if (this.disposed || !this.root) {
      return;
    }

    const hidden = input.hiddenForCapture === true;
    if (hidden !== this.lastHiddenForCapture) {
      this.lastHiddenForCapture = hidden;
      this.root.style.display = hidden ? "none" : "";
    }
    if (hidden) {
      return;
    }

    const { snapshot } = input;
    const isEnd = snapshot.mode === "victory" || snapshot.mode === "defeat";

    if (this.lastMode !== snapshot.mode) {
      this.lastMode = snapshot.mode;
      if (this.gameplayLayer) {
        this.gameplayLayer.style.display = snapshot.mode === "playing" ? "block" : "none";
      }
      this.menuOverlay?.classList.toggle("visible", snapshot.mode === "menu");
      this.pauseOverlay?.classList.toggle("visible", snapshot.mode === "paused");
      this.endOverlay?.classList.toggle("visible", isEnd);
    }

    if (snapshot.mode === "menu") {
      this.updateMenuOverlay(input);
      this.setVignette(null, 0);
      return;
    }

    if (snapshot.mode === "paused") {
      this.updatePauseOverlay(input);
      return;
    }

    if (isEnd) {
      this.updateEndOverlay(input);
      this.setVignette(null, 0);
      return;
    }

    this.updatePlayingHud(input);
  }

  private updateMenuOverlay(input: BarHudInput): void {
    const { snapshot, useXboxControls } = input;
    const doc = this.root?.ownerDocument;

    if (this.lastMenuLevelId !== snapshot.levelId) {
      this.lastMenuLevelId = snapshot.levelId;
      if (this.menuEyebrowEl) {
        const eraLabel =
          snapshot.levelId === "biker-bar"
            ? LEVEL_ERA_BADGES["biker-bar"]
            : snapshot.levelEra.toUpperCase();
        this.menuEyebrowEl.textContent = `${snapshot.levelBannerTitle} • ${eraLabel}`;
      }
      if (this.menuTaglineEl) {
        this.menuTaglineEl.textContent = snapshot.levelTagline;
      }
      for (const levelId of LEVEL_IDS) {
        const card = this.levelCardEls.get(levelId);
        card?.classList.toggle("selected", levelId === snapshot.levelId);
      }
    }

    if (this.lastMenuSelectedIndex !== input.menuSelectedIndex) {
      this.lastMenuSelectedIndex = input.menuSelectedIndex;
      for (let i = 0; i < this.menuButtons.length; i += 1) {
        this.menuButtons[i]?.classList.toggle("selected", i === input.menuSelectedIndex);
      }
    }

    if (this.lastHowToPlayOpen !== input.howToPlayOpen) {
      this.lastHowToPlayOpen = input.howToPlayOpen;
      this.menuHowToDrawer?.classList.toggle("visible", input.howToPlayOpen);
      this.levelSelectorEl?.classList.toggle("visible", !input.howToPlayOpen);
    }

    const rec = snapshot.records;
    if (
      this.menuRecordEl &&
      (snapshot.levelId !== this.lastMenuRecLevelId ||
        rec.bestScore !== this.lastMenuRecScore ||
        rec.bestTimeSec !== this.lastMenuRecTime ||
        rec.wins !== this.lastMenuRecWins ||
        rec.bestCombo !== this.lastMenuRecCombo)
    ) {
      this.lastMenuRecLevelId = snapshot.levelId;
      this.lastMenuRecScore = rec.bestScore;
      this.lastMenuRecTime = rec.bestTimeSec;
      this.lastMenuRecWins = rec.wins;
      this.lastMenuRecCombo = rec.bestCombo;
      const hasRecord = rec.bestScore > 0 || rec.wins > 0;
      this.menuRecordEl.classList.toggle("visible", hasRecord);
      if (hasRecord) {
        const bestTime = rec.bestTimeSec > 0 ? formatBarClock(rec.bestTimeSec) : "--:--";
        this.menuRecordEl.textContent = `BEST ${rec.bestScore.toLocaleString()} PTS • FASTEST ${bestTime} • ${String(rec.wins)} WINS`;
      }
    }

    for (let i = 0; i < LEVEL_IDS.length; i += 1) {
      const id = LEVEL_IDS[i];
      if (!id) continue;
      const r = snapshot.allLevelRecords[id];
      if (
        r.bestScore === this.lastLevelRecScores[i] &&
        r.bestTimeSec === this.lastLevelRecTimes[i] &&
        r.wins === this.lastLevelRecWins[i]
      ) {
        continue;
      }
      this.lastLevelRecScores[i] = r.bestScore;
      this.lastLevelRecTimes[i] = r.bestTimeSec;
      this.lastLevelRecWins[i] = r.wins;
      const badge = this.levelRecordEls.get(id);
      if (!badge) continue;
      const hasRec = r.bestScore > 0 || r.wins > 0;
      badge.classList.toggle("has-record", hasRec);
      if (hasRec) {
        const timePart = r.bestTimeSec > 0 ? ` • ${formatBarClock(r.bestTimeSec)}` : "";
        badge.textContent = `BEST ${r.bestScore.toLocaleString()}${timePart}`;
      } else {
        badge.textContent = "UNPLAYED";
      }
    }

    const inputModeKey = useXboxControls ? "xbox" : "keyboard-mouse";
    if (doc && inputModeKey !== this.lastMenuInputMode) {
      this.lastMenuInputMode = inputModeKey;
      if (this.menuFooterEl) {
        this.menuFooterEl.dataset["inputMode"] = inputModeKey;
        this.menuFooterEl.textContent = "";
        if (useXboxControls) {
          appendInlineHintElements(
            doc,
            this.menuFooterEl,
            [{ glyph: "DPAD" }, " Move  ", { glyph: "A" }, " Play  ", { glyph: "B" }, " Back"],
            { sizePx: 18 },
          );
        } else {
          this.menuFooterEl.appendChild(createKeycap(doc, "W/S"));
          const nav = doc.createElement("span");
          nav.textContent = "Move";
          this.menuFooterEl.appendChild(nav);
          this.menuFooterEl.appendChild(createKeycap(doc, "Enter"));
          const sel = doc.createElement("span");
          sel.textContent = "Play";
          this.menuFooterEl.appendChild(sel);
          this.menuFooterEl.appendChild(createKeycap(doc, "Esc"));
          const back = doc.createElement("span");
          back.textContent = "Back";
          this.menuFooterEl.appendChild(back);
        }
      }
      if (this.levelSwitchHintEl) {
        this.levelSwitchHintEl.dataset["inputMode"] = inputModeKey;
        this.levelSwitchHintEl.textContent = "";
        if (useXboxControls) {
          appendInlineHintElements(
            doc,
            this.levelSwitchHintEl,
            [{ glyph: "LB" }, "/", { glyph: "RB" }, " SWITCH SCENARIO"],
            { sizePx: 18 },
          );
        } else {
          this.levelSwitchHintEl.appendChild(createKeycap(doc, "A/D", true));
          const sep = doc.createElement("span");
          sep.textContent = "or";
          this.levelSwitchHintEl.appendChild(sep);
          this.levelSwitchHintEl.appendChild(createKeycap(doc, "←/→", true));
          const lbl = doc.createElement("span");
          lbl.textContent = "SWITCH SCENARIO";
          this.levelSwitchHintEl.appendChild(lbl);
        }
      }
      if (this.menuCtrlListEl && this.menuTipListEl) {
        populateGuideCards(doc, this.menuCtrlListEl, this.menuTipListEl, useXboxControls);
      }
    }
  }

  private updatePauseOverlay(input: BarHudInput): void {
    const doc = this.root?.ownerDocument;
    const focusIdx = input.pauseFocusIndex ?? input.pauseSelectedIndex;
    if (this.lastPauseSelectedIndex !== focusIdx) {
      this.lastPauseSelectedIndex = focusIdx;
      for (let i = 0; i < this.pauseButtons.length; i += 1) {
        this.pauseButtons[i]?.classList.toggle("selected", i === focusIdx);
      }
      this.pauseMuteRowEl?.classList.toggle("selected", focusIdx === 3);
      this.pauseSensRowEl?.classList.toggle("selected", focusIdx === 4);
    }

    const muted = input.audioMuted === true;
    if (this.pauseMutePillEl && muted !== this.lastPauseAudioMuted) {
      this.lastPauseAudioMuted = muted;
      this.pauseMutePillEl.textContent = muted ? "MUTED" : "ON";
      this.pauseMutePillEl.classList.toggle("muted", muted);
    }

    const sens = clampLookSensitivity(input.lookSensitivity ?? input.snapshot.lookSensitivity);
    this.currentSensitivity = sens;
    const sensHundredths = Math.round(sens * 100);
    if (this.pauseSensValEl && sensHundredths !== this.lastPauseSensitivityHundredths) {
      this.lastPauseSensitivityHundredths = sensHundredths;
      this.pauseSensValEl.textContent = `${sens.toFixed(2)}×`;
    }

    const pauseLevelSig = `${input.snapshot.levelId}:${input.snapshot.levelBannerTitle}`;
    if (this.pauseEyebrowEl && pauseLevelSig !== this.lastPauseLevelSig) {
      this.lastPauseLevelSig = pauseLevelSig;
      this.pauseEyebrowEl.textContent = input.snapshot.levelBannerTitle;
    }

    const inputModeKey = input.useXboxControls ? "xbox" : "keyboard-mouse";
    if (doc && inputModeKey !== this.lastPauseInputMode) {
      this.lastPauseInputMode = inputModeKey;
      if (this.pauseCtrlListEl && this.pauseTipListEl) {
        populateGuideCards(doc, this.pauseCtrlListEl, this.pauseTipListEl, input.useXboxControls);
      }
      if (this.pauseFooterEl) {
        this.pauseFooterEl.dataset["inputMode"] = inputModeKey;
        this.pauseFooterEl.textContent = "";
        if (input.useXboxControls) {
          appendInlineHintElements(
            doc,
            this.pauseFooterEl,
            [{ glyph: "DPAD" }, " Nav   ", { glyph: "A" }, " Select   ", { glyph: "B" }, " Back"],
            { sizePx: 19 },
          );
        } else {
          this.pauseFooterEl.appendChild(createKeycap(doc, "W/S"));
          const nav = doc.createElement("span");
          nav.textContent = "Nav";
          this.pauseFooterEl.appendChild(nav);
          this.pauseFooterEl.appendChild(createKeycap(doc, "A/D"));
          const adj = doc.createElement("span");
          adj.textContent = "Tune";
          this.pauseFooterEl.appendChild(adj);
          this.pauseFooterEl.appendChild(createKeycap(doc, "Esc"));
          const back = doc.createElement("span");
          back.textContent = "Back";
          this.pauseFooterEl.appendChild(back);
        }
      }
    }
  }

  private updateEndOverlay(input: BarHudInput): void {
    const { snapshot, useXboxControls } = input;
    const doc = this.root?.ownerDocument;
    const isVictory = snapshot.mode === "victory";

    if (this.lastEndSelectedIndex !== input.endSelectedIndex) {
      this.lastEndSelectedIndex = input.endSelectedIndex;
      for (let i = 0; i < this.endButtons.length; i += 1) {
        this.endButtons[i]?.classList.toggle("selected", i === input.endSelectedIndex);
      }
    }

    const endInputMode = useXboxControls ? "xbox" : "keyboard-mouse";
    if (doc && this.endFooterEl && endInputMode !== this.lastEndInputMode) {
      this.lastEndInputMode = endInputMode;
      this.endFooterEl.dataset["inputMode"] = endInputMode;
      this.endFooterEl.textContent = "";
      if (useXboxControls) {
        appendInlineHintElements(
          doc,
          this.endFooterEl,
          [
            { glyph: "DPAD" },
            " Navigate   ",
            { glyph: "A" },
            " Select   ",
            { glyph: "B" },
            " Back",
          ],
          { sizePx: 18 },
        );
      } else {
        this.endFooterEl.appendChild(createKeycap(doc, "A/D"));
        const nav = doc.createElement("span");
        nav.textContent = "Navigate";
        this.endFooterEl.appendChild(nav);
        this.endFooterEl.appendChild(createKeycap(doc, "Enter"));
        const sel = doc.createElement("span");
        sel.textContent = "Select";
        this.endFooterEl.appendChild(sel);
        this.endFooterEl.appendChild(createKeycap(doc, "Esc"));
        const back = doc.createElement("span");
        back.textContent = "Back";
        this.endFooterEl.appendChild(back);
      }
    }

    const elapsedFloor = Math.floor(snapshot.elapsedSec);
    const bestTimeSec = snapshot.records.bestTimeSec;
    if (
      snapshot.levelId === this.lastEndLevelId &&
      snapshot.levelBannerTitle === this.lastEndBannerTitle &&
      snapshot.victoryTitle === this.lastEndVictoryTitle &&
      snapshot.mode === this.lastEndMode &&
      snapshot.lastRank === this.lastEndRank &&
      snapshot.score === this.lastEndScore &&
      snapshot.lastRunWasNewRecord === this.lastEndNewRecord &&
      snapshot.koCount === this.lastEndKoCount &&
      snapshot.totalPatrons === this.lastEndTotalPatrons &&
      elapsedFloor === this.lastEndElapsedFloor &&
      snapshot.maxCombo === this.lastEndMaxCombo &&
      snapshot.parryCount === this.lastEndParryCount &&
      snapshot.weaponKoCount === this.lastEndWeaponKoCount &&
      snapshot.bloodSplatterCount === this.lastEndBloodSplatterCount &&
      bestTimeSec === this.lastEndBestTimeSec
    ) {
      return;
    }
    this.lastEndLevelId = snapshot.levelId;
    this.lastEndBannerTitle = snapshot.levelBannerTitle;
    this.lastEndVictoryTitle = snapshot.victoryTitle;
    this.lastEndMode = snapshot.mode;
    this.lastEndRank = snapshot.lastRank;
    this.lastEndScore = snapshot.score;
    this.lastEndNewRecord = snapshot.lastRunWasNewRecord;
    this.lastEndKoCount = snapshot.koCount;
    this.lastEndTotalPatrons = snapshot.totalPatrons;
    this.lastEndElapsedFloor = elapsedFloor;
    this.lastEndMaxCombo = snapshot.maxCombo;
    this.lastEndParryCount = snapshot.parryCount;
    this.lastEndWeaponKoCount = snapshot.weaponKoCount;
    this.lastEndBloodSplatterCount = snapshot.bloodSplatterCount;
    this.lastEndBestTimeSec = bestTimeSec;
    const bestTimeStr = bestTimeSec > 0 ? formatBarClock(bestTimeSec) : "--:--";

    if (this.endEyebrowEl) {
      this.endEyebrowEl.textContent = isVictory
        ? `${snapshot.levelBannerTitle} CLEARED`
        : `${snapshot.levelBannerTitle} • OVER`;
    }
    if (this.endTitleEl) {
      this.endTitleEl.textContent = isVictory ? snapshot.victoryTitle : "KNOCKED OUT";
      this.endTitleEl.className = isVictory ? "bar-end-title" : "bar-end-title defeat";
    }
    if (this.endRankBadgeEl) {
      this.endRankBadgeEl.textContent = isVictory ? snapshot.lastRank : "KO";
      this.endRankBadgeEl.className = isVictory
        ? `bar-rank-badge rank-${snapshot.lastRank}`
        : "bar-rank-badge rank-C";
    }
    if (this.endRankTitleEl) {
      this.endRankTitleEl.textContent = isVictory
        ? `BRAWLER RANK • ${RANK_TITLES[snapshot.lastRank]}`
        : `OUTNUMBERED IN ${snapshot.levelShortName}`;
    }
    if (this.endScoreTextEl) {
      this.endScoreTextEl.textContent = `${snapshot.score.toLocaleString()} PTS`;
    }
    if (this.endNewRecordEl) {
      this.endNewRecordEl.classList.toggle("visible", snapshot.lastRunWasNewRecord);
    }
    if (this.endStatKosEl) {
      this.endStatKosEl.textContent = `${String(snapshot.koCount)} / ${String(snapshot.totalPatrons)}`;
    }
    if (this.endStatTimeEl) {
      this.endStatTimeEl.textContent = formatBarClock(snapshot.elapsedSec);
    }
    if (this.endStatComboEl) {
      this.endStatComboEl.textContent = `${String(snapshot.maxCombo)}×`;
    }
    if (this.endStatParriesEl) {
      this.endStatParriesEl.textContent = String(snapshot.parryCount);
    }
    if (this.endStatWeaponsEl) {
      this.endStatWeaponsEl.textContent = `${String(snapshot.weaponKoCount)} / ${String(snapshot.bloodSplatterCount)}`;
    }
    if (this.endStatBestTimeEl) {
      this.endStatBestTimeEl.textContent = bestTimeStr;
    }
  }

  private updatePlayingHud(input: BarHudInput): void {
    const { snapshot, useXboxControls } = input;
    const doc = this.root?.ownerDocument;

    // 1. Top-Left Status & Clock
    if (this.aliveCountEl && snapshot.remainingPatrons !== this.lastRemainingPatrons) {
      this.lastRemainingPatrons = snapshot.remainingPatrons;
      this.aliveCountEl.textContent = `${String(snapshot.remainingPatrons)} ALIVE`;
    }

    const clockSeconds = Math.max(0, Math.floor(snapshot.elapsedSec));
    if (this.clockEl && clockSeconds !== this.lastClockSeconds) {
      this.lastClockSeconds = clockSeconds;
      this.clockEl.textContent = formatBarClock(clockSeconds);
    }

    // 2. Boss Health Bar Banner & Status Badge (including Phase 2 highlight)
    const boss = snapshot.bossActive && input.boss && input.boss.hp > 0 ? input.boss : null;
    const bossAlive = boss !== null;

    const brawlStatusClass = bossAlive ? "boss" : snapshot.brawlActive ? "brawl" : "calm";
    if (
      this.brawlBadgeEl &&
      (snapshot.levelId !== this.lastBrawlLevelId || brawlStatusClass !== this.lastBrawlStatusClass)
    ) {
      this.lastBrawlLevelId = snapshot.levelId;
      this.lastBrawlStatusClass = brawlStatusClass;
      const brawlStatusLabel = bossAlive
        ? `${snapshot.brawlBadgeLabel} • ${snapshot.bossName.toUpperCase()} ACTIVE!`
        : snapshot.brawlActive
          ? `${snapshot.brawlBadgeLabel}!`
          : `${snapshot.calmBadgeLabel} — START A FIGHT`;
      this.brawlBadgeEl.textContent = brawlStatusLabel;
      this.brawlBadgeEl.className =
        brawlStatusClass === "calm" ? "bar-brawl-badge" : `bar-brawl-badge ${brawlStatusClass}`;
    }

    const bossLabelName = boss ? boss.name : "";
    const bossHp = boss ? boss.hp : -1;
    const bossMaxHp = boss ? boss.maxHp : -1;
    const bossPhase: BossPhase = boss?.phase ?? 1;
    if (
      this.bossBannerEl &&
      (bossAlive !== this.lastBossVisible ||
        (bossAlive &&
          (snapshot.levelId !== this.lastBossLevelId ||
            bossLabelName !== this.lastBossName ||
            bossHp !== this.lastBossHp ||
            bossMaxHp !== this.lastBossMaxHp ||
            bossPhase !== this.lastBossPhase)))
    ) {
      this.lastBossVisible = bossAlive;
      this.lastBossLevelId = snapshot.levelId;
      this.lastBossName = bossLabelName;
      this.lastBossHp = bossHp;
      this.lastBossMaxHp = bossMaxHp;
      this.lastBossPhase = bossPhase;
      this.bossBannerEl.classList.toggle("visible", bossAlive);
      this.bossBannerEl.classList.toggle("phase-2", bossAlive && bossPhase === 2);
      if (boss && this.bossNameEl && this.bossHpTextEl && this.bossFillEl) {
        const ratio = Math.max(0, Math.min(1, boss.hp / Math.max(1, boss.maxHp)));
        this.bossNameEl.textContent =
          bossPhase === 2
            ? `${bossLabelName.toUpperCase()} • PHASE 2 ENRAGED`
            : `${bossLabelName.toUpperCase()} • SCENARIO BOSS`;
        this.bossHpTextEl.textContent = `${String(boss.hp)} / ${String(boss.maxHp)}`;
        this.bossFillEl.style.transform = `scaleX(${String(Math.round(ratio * 100) / 100)})`;
      }
    }

    // 3. Score, Combo & Kill Feed
    if (this.scoreValEl && snapshot.score !== this.lastScore) {
      this.lastScore = snapshot.score;
      this.scoreValEl.textContent = `${snapshot.score.toLocaleString()} PTS`;
    }

    const displayCombo = snapshot.combo >= 2 ? snapshot.combo : 0;
    if (this.comboBadgeEl && displayCombo !== this.lastCombo) {
      this.lastCombo = displayCombo;
      this.comboBadgeEl.classList.toggle("visible", displayCombo > 0);
      if (displayCombo > 0) {
        this.comboBadgeEl.textContent = `${String(displayCombo)}× COMBO`;
      }
    }

    const rawFeed = input.killFeed;
    const rawLen = rawFeed ? rawFeed.length : 0;
    const visibleCount = Math.min(3, rawLen);
    const startIdx = rawLen - visibleCount;
    const f0 = visibleCount > 0 ? (rawFeed?.[startIdx] ?? "") : "";
    const f1 = visibleCount > 1 ? (rawFeed?.[startIdx + 1] ?? "") : "";
    const f2 = visibleCount > 2 ? (rawFeed?.[startIdx + 2] ?? "") : "";
    if (
      doc &&
      this.killFeedEl &&
      (visibleCount !== this.lastKillFeedCount ||
        f0 !== this.lastKillFeed0 ||
        f1 !== this.lastKillFeed1 ||
        f2 !== this.lastKillFeed2)
    ) {
      this.lastKillFeedCount = visibleCount;
      this.lastKillFeed0 = f0;
      this.lastKillFeed1 = f1;
      this.lastKillFeed2 = f2;
      this.killFeedEl.textContent = "";
      for (let i = 0; i < visibleCount; i += 1) {
        const line = i === 0 ? f0 : i === 1 ? f1 : f2;
        const item = doc.createElement("div");
        item.className = "bar-killfeed-item";
        item.textContent = line;
        this.killFeedEl.appendChild(item);
      }
    }

    // 4. Center Reactive Crosshair, Charge Ring, Parry Arc, Hit Confirm, Damage Arc & Locator
    const crosshairState = snapshot.smiteAiming
      ? "smite"
      : snapshot.isBlocking || snapshot.parryFlashTimer > 0
        ? "blocking"
        : snapshot.heavyChargeRatio > 0.05
          ? "charging"
          : snapshot.enemyInStrikeRange
            ? "in-range"
            : "idle";
    if (this.crosshairEl && crosshairState !== this.lastCrosshairSig) {
      this.lastCrosshairSig = crosshairState;
      this.crosshairEl.className =
        crosshairState === "idle" ? "bar-crosshair" : `bar-crosshair ${crosshairState}`;
    }

    const chargePct =
      snapshot.heavyChargeRatio > 0.03
        ? Math.max(0, Math.min(100, Math.round(snapshot.heavyChargeRatio * 100)))
        : 0;
    if (this.chargeRingEl && chargePct !== this.lastChargePct) {
      this.lastChargePct = chargePct;
      this.chargeRingEl.classList.toggle("visible", chargePct > 0);
      this.chargeRingEl.dataset["chargePct"] = String(chargePct);
      if (this.chargeRingProgressEl) {
        const dashOffset = CHARGE_RING_CIRCUMFERENCE * (1 - chargePct / 100);
        this.chargeRingProgressEl.style.strokeDashoffset = dashOffset.toFixed(2);
      }
    }

    const parryArcState =
      snapshot.parryFlashTimer > 0 ? "parry" : snapshot.isBlocking ? "blocking" : "off";
    if (this.parryArcEl && parryArcState !== this.lastParryArcState) {
      this.lastParryArcState = parryArcState;
      this.parryArcEl.className =
        parryArcState === "off" ? "bar-parry-arc" : `bar-parry-arc ${parryArcState}`;
    }

    const hitConfirmSig =
      snapshot.hitConfirmTimer > 0 ? (snapshot.hitConfirmKo ? "ko" : "hit") : "off";
    if (this.hitConfirmEl && hitConfirmSig !== this.lastHitConfirmSig) {
      this.lastHitConfirmSig = hitConfirmSig;
      this.hitConfirmEl.className =
        hitConfirmSig === "off"
          ? "bar-hit-confirm"
          : hitConfirmSig === "ko"
            ? "bar-hit-confirm visible ko"
            : "bar-hit-confirm visible";
    }

    const damageArcVisible = snapshot.damageFlashTimer > 0;
    const damageArcDeg = damageArcVisible
      ? Math.round((snapshot.lastDamageAngle * 180) / Math.PI)
      : 0;
    const damageArcOpacity = damageArcVisible
      ? Math.min(95, Math.max(25, Math.round(snapshot.damageFlashTimer * 240)))
      : 0;
    if (
      this.damageArcEl &&
      (damageArcVisible !== this.lastDamageArcVisible ||
        damageArcDeg !== this.lastDamageArcDeg ||
        damageArcOpacity !== this.lastDamageArcOpacity)
    ) {
      this.lastDamageArcVisible = damageArcVisible;
      this.lastDamageArcDeg = damageArcDeg;
      this.lastDamageArcOpacity = damageArcOpacity;
      this.damageArcEl.classList.toggle("visible", damageArcVisible);
      this.damageArcEl.style.transform = `rotate(${String(damageArcDeg)}deg)`;
      this.damageArcEl.style.opacity = damageArcVisible ? (damageArcOpacity / 100).toFixed(2) : "0";
    }

    const locatorVisible = snapshot.nearestEnemyAngle !== null && snapshot.brawlActive;
    const locatorDeg =
      snapshot.nearestEnemyAngle !== null
        ? Math.round((snapshot.nearestEnemyAngle * 180) / Math.PI)
        : 0;
    if (
      this.enemyLocatorEl &&
      (locatorVisible !== this.lastLocatorVisible ||
        (locatorVisible && locatorDeg !== this.lastLocatorDeg))
    ) {
      this.lastLocatorVisible = locatorVisible;
      this.lastLocatorDeg = locatorDeg;
      this.enemyLocatorEl.classList.toggle("visible", locatorVisible);
      if (locatorVisible) {
        this.enemyLocatorEl.style.transform = `rotate(${String(locatorDeg)}deg)`;
      }
    }

    // Pickup Prompt
    const pickup = snapshot.targetedPickup;
    const pickupId = pickup ? pickup.id : null;
    const pickupMoose = Boolean(pickup?.isMooseMachete);
    let pickupDetail = "";
    if (pickup) {
      const pSpec = getWeaponSpec(pickup.weaponId);
      if (pSpec.kind === "firearm") {
        const ammo = input.targetedPickupAmmo ?? pSpec.maxAmmo ?? 0;
        const maxAmmo = input.targetedPickupMaxAmmo ?? pSpec.maxAmmo ?? 0;
        pickupDetail = ammo > 0 ? `${String(ammo)}/${String(maxAmmo)}` : "CLUB";
      } else {
        const durPct =
          input.targetedPickupMaxDurability && input.targetedPickupMaxDurability > 0
            ? Math.max(
                0,
                Math.min(
                  100,
                  Math.round(
                    ((input.targetedPickupDurability ?? input.targetedPickupMaxDurability) /
                      input.targetedPickupMaxDurability) *
                      100,
                  ),
                ),
              )
            : 100;
        pickupDetail = `${String(durPct)}%`;
      }
    }
    if (
      doc &&
      this.pickupPromptEl &&
      (pickupId !== this.lastPickupId ||
        (pickup !== null &&
          (pickupDetail !== this.lastPickupDetail ||
            useXboxControls !== this.lastPickupXbox ||
            pickupMoose !== this.lastPickupMoose)))
    ) {
      this.lastPickupId = pickupId;
      this.lastPickupDetail = pickupDetail;
      this.lastPickupXbox = useXboxControls;
      this.lastPickupMoose = pickupMoose;
      this.pickupPromptEl.classList.toggle("visible", pickup !== null);
      this.pickupPromptEl.classList.toggle("moose", pickupMoose);
      this.pickupPromptEl.textContent = "";
      if (pickup) {
        const verb = pickup.isMooseMachete ? "PULL" : "GRAB";
        const label = `${verb} ${pickup.name.toUpperCase()} • ${pickupDetail}`;
        if (useXboxControls) {
          appendInlineHintElements(doc, this.pickupPromptEl, [{ glyph: "RB" }, ` ${label}`], {
            sizePx: 20,
          });
        } else {
          this.pickupPromptEl.appendChild(createKeycap(doc, "F"));
          const span = doc.createElement("span");
          span.textContent = label;
          this.pickupPromptEl.appendChild(span);
        }
      }
    }

    // Smite Aim Prompt
    const smiteTenths = snapshot.smiteAiming
      ? Math.max(0, Math.round(snapshot.smiteAimRemainingSec * 10))
      : -1;
    if (
      doc &&
      this.smitePromptEl &&
      (snapshot.smiteAiming !== this.lastSmitePromptActive ||
        smiteTenths !== this.lastSmitePromptTenths ||
        useXboxControls !== this.lastSmitePromptXbox)
    ) {
      this.lastSmitePromptActive = snapshot.smiteAiming;
      this.lastSmitePromptTenths = smiteTenths;
      this.lastSmitePromptXbox = useXboxControls;
      this.smitePromptEl.classList.toggle("visible", snapshot.smiteAiming);
      this.smitePromptEl.textContent = "";
      if (snapshot.smiteAiming) {
        const secStr = snapshot.smiteAimRemainingSec.toFixed(1);
        if (useXboxControls) {
          appendInlineHintElements(
            doc,
            this.smitePromptEl,
            [{ glyph: "RT" }, ` FIRE SMITE (${secStr}s)`],
            { sizePx: 19 },
          );
        } else {
          this.smitePromptEl.appendChild(createKeycap(doc, "LMB"));
          const span = doc.createElement("span");
          span.textContent = `FIRE SMITE (${secStr}s)`;
          this.smitePromptEl.appendChild(span);
        }
      }
    }

    // 5. Desktop Pointer-Lock Prompt (Top-Center top: 66px)
    const showLockPrompt =
      !input.useXboxControls && !input.gamepadConnected && !input.pointerLocked;
    if (this.lockPromptBtn && showLockPrompt !== this.lastLockPromptVisible) {
      this.lastLockPromptVisible = showLockPrompt;
      this.lockPromptBtn.classList.toggle("visible", showLockPrompt);
    }

    // 6. Bottom-Left Health, Stamina, KO Kick Pip & 3-Segment Rage (scaleX fills)
    const hpPct = Math.max(
      0,
      Math.min(100, Math.round((snapshot.playerHp / Math.max(1, snapshot.playerMaxHp)) * 100)),
    );
    const lowHp = snapshot.playerHp <= 30;
    if (
      this.hpValEl &&
      this.hpFillEl &&
      (snapshot.playerHp !== this.lastHp || hpPct !== this.lastHpPct || lowHp !== this.lastLowHp)
    ) {
      this.lastHp = snapshot.playerHp;
      this.lastHpPct = hpPct;
      this.lastLowHp = lowHp;
      this.hpValEl.textContent = String(snapshot.playerHp);
      this.hpValEl.className = lowHp ? "bar-meter-val low" : "bar-meter-val";
      this.hpFillEl.style.transform = `scaleX(${String(hpPct / 100)})`;
      this.hpFillEl.className = lowHp ? "bar-hp-fill low" : "bar-hp-fill";
    }

    const staminaPct = Math.max(
      0,
      Math.min(100, Math.round((snapshot.playerStamina / PLAYER_MAX_STAMINA) * 100)),
    );
    if (this.staminaFillEl && staminaPct !== this.lastStaminaPct) {
      this.lastStaminaPct = staminaPct;
      this.staminaFillEl.style.transform = `scaleX(${String(staminaPct / 100)})`;
    }

    const kickPipPct = Math.max(0, Math.min(100, Math.round(snapshot.koKickReadyRatio * 100)));
    const kickPipReady = kickPipPct >= 100;
    if (
      this.kickPipEl &&
      this.kickPipFillEl &&
      (kickPipPct !== this.lastKickPipPct || kickPipReady !== this.lastKickPipReady)
    ) {
      this.lastKickPipPct = kickPipPct;
      this.lastKickPipReady = kickPipReady;
      this.kickPipEl.classList.toggle("ready", kickPipReady);
      this.kickPipFillEl.style.transform = `scaleX(${String(kickPipPct / 100)})`;
    }

    const seg1Pct = snapshot.berserkActive
      ? Math.max(
          0,
          Math.min(100, Math.round((snapshot.berserkRemainingSec / BERSERK_DURATION_SEC) * 100)),
        )
      : Math.max(0, Math.min(100, Math.round((snapshot.playerRage / RAGE_BAR_SIZE) * 100)));
    const seg2Pct = snapshot.berserkActive
      ? seg1Pct
      : Math.max(
          0,
          Math.min(100, Math.round(((snapshot.playerRage - RAGE_BAR_SIZE) / RAGE_BAR_SIZE) * 100)),
        );
    const seg3Pct = snapshot.berserkActive
      ? seg1Pct
      : Math.max(
          0,
          Math.min(
            100,
            Math.round(((snapshot.playerRage - RAGE_BAR_SIZE * 2) / RAGE_BAR_SIZE) * 100),
          ),
        );
    const shockwaveReady =
      !snapshot.berserkActive &&
      !snapshot.smiteAiming &&
      snapshot.playerRage >= SHOCKWAVE_RAGE_COST;
    const berserkReady =
      !snapshot.berserkActive && !snapshot.smiteAiming && snapshot.playerRage >= BERSERK_RAGE_COST;
    const smiteReady =
      !snapshot.berserkActive && !snapshot.smiteAiming && snapshot.playerRage >= SMITE_RAGE_COST;
    const berserkTenths = snapshot.berserkActive
      ? Math.round(snapshot.berserkRemainingSec * 10)
      : -1;

    if (this.rageFill1El && seg1Pct !== this.lastRageSeg1Pct) {
      this.lastRageSeg1Pct = seg1Pct;
      this.rageFill1El.style.transform = `scaleX(${String(seg1Pct / 100)})`;
    }
    if (this.rageFill2El && seg2Pct !== this.lastRageSeg2Pct) {
      this.lastRageSeg2Pct = seg2Pct;
      this.rageFill2El.style.transform = `scaleX(${String(seg2Pct / 100)})`;
    }
    if (this.rageFill3El && seg3Pct !== this.lastRageSeg3Pct) {
      this.lastRageSeg3Pct = seg3Pct;
      this.rageFill3El.style.transform = `scaleX(${String(seg3Pct / 100)})`;
    }

    const seg1Lit = shockwaveReady || snapshot.berserkActive;
    if (
      this.rageTrack1El &&
      this.rageFill1El &&
      this.rageLbl1El &&
      seg1Lit !== this.lastRageSeg1Lit
    ) {
      this.lastRageSeg1Lit = seg1Lit;
      this.rageTrack1El.classList.toggle("ready", seg1Lit);
      this.rageFill1El.classList.toggle("ready", seg1Lit);
      this.rageLbl1El.classList.toggle("ready", seg1Lit);
    }

    const seg2Lit = berserkReady || snapshot.berserkActive;
    if (
      this.rageTrack2El &&
      this.rageFill2El &&
      this.rageLbl2El &&
      seg2Lit !== this.lastRageSeg2Lit
    ) {
      this.lastRageSeg2Lit = seg2Lit;
      this.rageTrack2El.classList.toggle("ready", seg2Lit);
      this.rageFill2El.classList.toggle("ready", seg2Lit);
      this.rageLbl2El.classList.toggle("ready", seg2Lit);
    }

    const seg3Lit = smiteReady || snapshot.smiteAiming;
    if (
      this.rageTrack3El &&
      this.rageFill3El &&
      this.rageLbl3El &&
      seg3Lit !== this.lastRageSeg3Lit
    ) {
      this.lastRageSeg3Lit = seg3Lit;
      this.rageTrack3El.classList.toggle("smite-ready", seg3Lit);
      this.rageFill3El.classList.toggle("smite-ready", seg3Lit);
      this.rageLbl3El.classList.toggle("smite-ready", seg3Lit);
    }

    const rageStatusTier: RageStatusTier = snapshot.smiteAiming
      ? "smite-aiming"
      : snapshot.berserkActive
        ? "berserk-active"
        : smiteReady
          ? "smite-ready"
          : berserkReady
            ? "berserk-ready"
            : shockwaveReady
              ? "shockwave-ready"
              : "building";
    const rageStatusValue =
      rageStatusTier === "smite-aiming"
        ? smiteTenths
        : rageStatusTier === "berserk-active"
          ? berserkTenths
          : rageStatusTier === "building"
            ? snapshot.playerRage
            : -1;
    const isReadyHintTier =
      rageStatusTier === "smite-ready" ||
      rageStatusTier === "berserk-ready" ||
      rageStatusTier === "shockwave-ready";

    if (
      doc &&
      this.rageStatusEl &&
      (rageStatusTier !== this.lastRageStatusTier ||
        rageStatusValue !== this.lastRageStatusValue ||
        (isReadyHintTier && useXboxControls !== this.lastRageXbox))
    ) {
      this.lastRageStatusTier = rageStatusTier;
      this.lastRageStatusValue = rageStatusValue;
      this.lastRageXbox = useXboxControls;

      this.rageStatusEl.textContent = "";
      if (rageStatusTier === "smite-aiming") {
        this.rageStatusEl.className = "bar-rage-status smite";
        this.rageStatusEl.textContent = `SMITE ${snapshot.smiteAimRemainingSec.toFixed(1)}s`;
      } else if (rageStatusTier === "berserk-active") {
        this.rageStatusEl.className = "bar-rage-status active";
        this.rageStatusEl.textContent = `BERSERK ${snapshot.berserkRemainingSec.toFixed(1)}s`;
      } else if (rageStatusTier === "smite-ready") {
        this.rageStatusEl.className = "bar-rage-status smite";
        if (useXboxControls) {
          appendInlineHintElements(doc, this.rageStatusEl, [{ glyph: "X" }, " SMITE READY"], {
            sizePx: 18,
          });
        } else {
          this.rageStatusEl.appendChild(createKeycap(doc, "R", true));
          const span = doc.createElement("span");
          span.textContent = "SMITE READY";
          this.rageStatusEl.appendChild(span);
        }
      } else if (rageStatusTier === "berserk-ready") {
        this.rageStatusEl.className = "bar-rage-status berserk";
        if (useXboxControls) {
          appendInlineHintElements(doc, this.rageStatusEl, [{ glyph: "X" }, " BERSERK READY"], {
            sizePx: 18,
          });
        } else {
          this.rageStatusEl.appendChild(createKeycap(doc, "R", true));
          const span = doc.createElement("span");
          span.textContent = "BERSERK READY";
          this.rageStatusEl.appendChild(span);
        }
      } else if (rageStatusTier === "shockwave-ready") {
        this.rageStatusEl.className = "bar-rage-status shockwave";
        if (useXboxControls) {
          appendInlineHintElements(doc, this.rageStatusEl, [{ glyph: "X" }, " SHOCKWAVE READY"], {
            sizePx: 18,
          });
        } else {
          this.rageStatusEl.appendChild(createKeycap(doc, "R", true));
          const span = doc.createElement("span");
          span.textContent = "SHOCKWAVE READY";
          this.rageStatusEl.appendChild(span);
        }
      } else {
        this.rageStatusEl.className = "bar-rage-status";
        this.rageStatusEl.textContent = `${String(snapshot.playerRage)} / ${String(PLAYER_MAX_RAGE)} RAGE`;
      }
    }

    // 7. Bottom-Right Equipped Weapon Card (Firearm Ammo / Empty Club / Melee Durability)
    if (
      this.weaponKindEl &&
      this.weaponNameEl &&
      this.weaponDurFillEl &&
      this.weaponDurTextEl &&
      (snapshot.berserkActive !== this.lastWeaponBerserk ||
        snapshot.equippedWeapon !== this.lastWeaponId ||
        snapshot.weaponDurability !== this.lastWeaponDurability ||
        snapshot.weaponMaxDurability !== this.lastWeaponMaxDurability ||
        snapshot.weaponAmmo !== this.lastWeaponAmmo ||
        snapshot.weaponMaxAmmo !== this.lastWeaponMaxAmmo)
    ) {
      this.lastWeaponBerserk = snapshot.berserkActive;
      this.lastWeaponId = snapshot.equippedWeapon;
      this.lastWeaponDurability = snapshot.weaponDurability;
      this.lastWeaponMaxDurability = snapshot.weaponMaxDurability;
      this.lastWeaponAmmo = snapshot.weaponAmmo;
      this.lastWeaponMaxAmmo = snapshot.weaponMaxAmmo;

      if (snapshot.berserkActive) {
        this.weaponKindEl.textContent = "RAGE";
        this.weaponKindEl.className = "bar-weapon-kind sharp";
        this.weaponNameEl.textContent = "BERSERK FISTS";
        this.weaponDurFillEl.className = "bar-weapon-dur-fill";
        this.weaponDurFillEl.style.transform = "scaleX(1)";
        this.weaponDurTextEl.textContent = "∞";
      } else {
        const weaponSpec = getWeaponSpec(snapshot.equippedWeapon);
        if (weaponSpec.kind === "firearm") {
          const maxAmmo = Math.max(1, snapshot.weaponMaxAmmo || (weaponSpec.maxAmmo ?? 1));
          const hasAmmo = snapshot.weaponAmmo > 0;
          this.weaponKindEl.textContent = hasAmmo ? WEAPON_KIND_LABELS.firearm : "CLUB";
          this.weaponKindEl.className = hasAmmo ? "bar-weapon-kind firearm" : "bar-weapon-kind";
          this.weaponNameEl.textContent = weaponSpec.name.toUpperCase();
          this.weaponDurFillEl.className = hasAmmo
            ? "bar-weapon-dur-fill firearm"
            : "bar-weapon-dur-fill";
          const fillRatio = hasAmmo ? Math.max(0, Math.min(1, snapshot.weaponAmmo / maxAmmo)) : 1;
          this.weaponDurFillEl.style.transform = `scaleX(${String(Math.round(fillRatio * 100) / 100)})`;
          this.weaponDurTextEl.textContent = hasAmmo
            ? `${String(snapshot.weaponAmmo)} / ${String(maxAmmo)}`
            : "CLUB";
        } else {
          const isFists = snapshot.equippedWeapon === "fists" || snapshot.weaponMaxDurability <= 0;
          const weaponDurPct = isFists
            ? 100
            : Math.max(
                0,
                Math.min(
                  100,
                  Math.round(
                    (snapshot.weaponDurability / Math.max(1, snapshot.weaponMaxDurability)) * 100,
                  ),
                ),
              );
          this.weaponKindEl.textContent = WEAPON_KIND_LABELS[weaponSpec.kind];
          this.weaponKindEl.className = weaponSpec.sharp
            ? "bar-weapon-kind sharp"
            : "bar-weapon-kind";
          this.weaponNameEl.textContent = weaponSpec.name.toUpperCase();
          this.weaponDurFillEl.className = "bar-weapon-dur-fill";
          this.weaponDurFillEl.style.transform = `scaleX(${String(weaponDurPct / 100)})`;
          this.weaponDurTextEl.textContent = isFists
            ? "∞"
            : `${String(snapshot.weaponDurability)} / ${String(snapshot.weaponMaxDurability)}`;
        }
      }
    }

    const hintsModeKey = useXboxControls ? "xbox" : "keyboard-mouse";
    if (doc && this.actionHintsEl && hintsModeKey !== this.lastActionHintsMode) {
      this.lastActionHintsMode = hintsModeKey;
      this.actionHintsEl.dataset["inputMode"] = hintsModeKey;
      this.actionHintsEl.textContent = "";
      const entries: readonly {
        readonly glyph: "RT" | "LT" | "LB" | "Y";
        readonly key: string;
        readonly label: string;
      }[] = [
        { glyph: "RT", key: "LMB", label: "Strike" },
        { glyph: "LT", key: "RMB", label: "Block" },
        { glyph: "LB", key: "Shift", label: "Kick" },
        { glyph: "Y", key: "Q", label: "Throw" },
      ];
      for (const entry of entries) {
        const item = doc.createElement("span");
        item.className = "bar-hint-item";
        if (useXboxControls) {
          appendInlineHintElements(doc, item, [{ glyph: entry.glyph }, ` ${entry.label}`], {
            sizePx: 18,
          });
        } else {
          item.appendChild(createKeycap(doc, entry.key, true));
          const span = doc.createElement("span");
          span.textContent = entry.label;
          item.appendChild(span);
        }
        this.actionHintsEl.appendChild(item);
      }
    }

    // 8. Screen-Edge Vignette (damage flash, Smite aim, low HP, Berserk tint, parry flash)
    let vignetteShadow: string | null = null;
    let vignetteOpacity = 0;
    if (snapshot.damageFlashTimer > 0) {
      vignetteShadow = VIGNETTE_HIT;
      vignetteOpacity = Math.min(0.9, 0.35 + snapshot.damageFlashTimer * 1.6);
    } else if (snapshot.smiteAiming) {
      vignetteShadow = VIGNETTE_SMITE;
      vignetteOpacity = 0.72;
    } else if (snapshot.berserkActive) {
      vignetteShadow = VIGNETTE_BERSERK;
      vignetteOpacity = 0.72;
    } else if (snapshot.parryFlashTimer > 0) {
      vignetteShadow = VIGNETTE_PARRY;
      vignetteOpacity = Math.min(0.7, snapshot.parryFlashTimer * 2.2);
    } else if (snapshot.playerHp <= 35) {
      vignetteShadow = VIGNETTE_LOW_HP;
      vignetteOpacity = Math.max(0.25, ((35 - snapshot.playerHp) / 35) * 0.78);
    }
    this.setVignette(vignetteShadow, Math.round(vignetteOpacity * 100));

    // 9. Toast Banner
    this.updateToast(input.toast);
  }

  private setVignette(boxShadow: string | null, opacityHundredths: number): void {
    if (!this.vignetteEl) {
      return;
    }
    if (boxShadow !== null && boxShadow !== this.lastVignetteShadow) {
      this.lastVignetteShadow = boxShadow;
      this.vignetteEl.style.boxShadow = boxShadow;
    }
    if (opacityHundredths !== this.lastVignetteOpacityHundredths) {
      this.lastVignetteOpacityHundredths = opacityHundredths;
      this.vignetteEl.style.opacity = (opacityHundredths / 100).toFixed(2);
    }
  }

  private updateToast(toast: HudToast | null): void {
    if (!this.toastEl) {
      return;
    }
    const tone = toast ? toast.tone : "";
    const text = toast ? toast.text : "";
    if (tone === this.lastToastTone && text === this.lastToastText) {
      return;
    }
    this.lastToastTone = tone;
    this.lastToastText = text;
    if (!toast) {
      this.toastEl.style.display = "none";
      return;
    }
    this.toastEl.textContent = toast.text;
    this.toastEl.className = `bar-toast ${toast.tone}`;
    this.toastEl.style.display = "block";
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
