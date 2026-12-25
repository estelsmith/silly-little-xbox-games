/**
 * Shared contracts for Tidewrack Rascals. Plain data only: no imports, no functions.
 * Owner: Package 2. Everyone else reads this file and never edits it.
 */

// ---------------------------------------------------------------- geometry
export const VIEW_W = 1280;
export const VIEW_H = 720;
export const CELL = 64;
export const GRID_COLS = 10;
/** Row 0 sits in the water; rows count upwards. */
export const GRID_ROWS = 6;
/** Nav grid pads one column each side and one row on top. Cell = row * NAV_COLS + (col + 1). */
export const NAV_COLS = 12;
export const NAV_ROWS = 7;
export const STEP_SEC = 1 / 60;
/** World y of raft-local y = 0 (the bottom edge of row 0). */
export const RAFT_BASE_Y = 560;

/** World pose of a raft. (x, y) is raft-local (GRID_COLS * CELL / 2, 0). Local y is negative upwards. */
export interface RaftFrame {
  x: number;
  y: number;
  scale: number;
  tiltRad: number;
}

export interface Point {
  x: number;
  y: number;
}

// ---------------------------------------------------------------- ids
export type RegionId = "pippin" | "lights" | "steps";
export type PhaseId =
  | "title"
  | "chart"
  | "sailing"
  | "fight"
  | "brawl"
  | "dig"
  | "oddity"
  | "harbour"
  | "finale"
  | "result";
type OverlayId = "none" | "build" | "crew";
export type DifficultyId = "breezy" | "blustery" | "barmy";
export type SpeciesId = "otter" | "puffin" | "crab" | "toad" | "hedgehog";
export type RivalId = "gulls" | "stoats" | "hushmoths" | "wrens";
export type TraitId =
  | "humsConstantly"
  | "collectsSpoons"
  | "terriblyPolite"
  | "thinksItsCaptain"
  | "superstitious"
  | "turnipFriend";
export type JobId = "guns" | "patch" | "bail" | "bash" | "sails" | "eat" | "sing" | "idle";
export type WhistleId = "steady" | "allHands" | "shipshape" | "takeFive" | "repel";
export type PartKind =
  | "barrel"
  | "bathtub"
  | "doorDeck"
  | "pianoLid"
  | "wardrobe"
  | "lobber"
  | "doubleBass"
  | "bedsheetSail"
  | "galley"
  | "manglePump"
  | "lamp"
  | "gramophone";
export type PartClass = "float" | "deck" | "room" | "fixture";
export type OddityId = "wardrobeGuest" | "gooseToll" | "lonelyKeeper" | "notBees";
export type HintId = "hook" | "build" | "patch" | "station" | "whistle" | "grapnel" | "dig";

// ---------------------------------------------------------------- raft
export interface PlacedPart {
  readonly id: number;
  readonly kind: PartKind;
  /** Bottom-left cell. */
  readonly col: number;
  readonly row: number;
  hp: number;
  /** Floats only: set at 0 hp, cleared once patched to SEAL_HP. */
  holed: boolean;
  /** Any other part that hit 0 hp but had to stay because the raft needs it. */
  wrecked: boolean;
  /** Guns only. */
  reloadSec: number;
  jamSec: number;
}

export interface RaftState {
  parts: PlacedPart[];
  nextPartId: number;
  /** Bumped on every structural change; walkers and views compare against it. */
  version: number;
}

export type RaftProblem =
  | "outOfBounds"
  | "overlap"
  | "floatsGoInWater"
  | "onlyFloatsInWater"
  | "needsSupport"
  | "notConnected"
  | "tooHeavy"
  | "unreachable"
  | "lastOfKind"
  | "tooManySails"
  | "cannotAfford";

export interface RaftStats {
  buoyancy: number;
  weight: number;
  berths: number;
  guns: number;
  sails: number;
}

// ---------------------------------------------------------------- actors on the raft
export interface Walker {
  /** Nav cell the actor is in or leaving. */
  cell: number;
  /** Nav cell being entered, or -1 when settled. */
  nextCell: number;
  /** 0..1 progress from cell to nextCell. */
  t: number;
  path: number[];
  pathPos: number;
  navVersion: number;
  stuckSec: number;
  /** > 0 while popping back to a safe cell; the actor is drawn hopping from popFrom to cell. */
  popSec: number;
  popFromX: number;
  popFromY: number;
  facing: 1 | -1;
}

export type JobReasonCode =
  | "gunsReady"
  | "enemyWavering"
  | "partHurt"
  | "floatHoled"
  | "waterHigh"
  | "waterSafety"
  | "boarders"
  | "captainHit"
  | "sailing"
  | "hungry"
  | "glum"
  | "whistle"
  | "nothingToDo";

export interface JobReason {
  readonly code: JobReasonCode;
  /** Number quoted in the crew card, e.g. the water level. */
  readonly value: number;
}

export interface JobAssignment {
  job: JobId;
  /** Unique claim key, e.g. "guns:12". "idle" is never claimed. */
  slotKey: string;
  partId: number;
  /** Nav cell to work from, or -1 when idle. */
  cell: number;
  score: number;
  reason: JobReason;
  heldSec: number;
}

export interface CrewMember {
  readonly id: number;
  readonly name: string;
  readonly species: SpeciesId;
  readonly trait: TraitId;
  belly: number;
  cheer: number;
  grit: number;
  /** > 0 while overboard. */
  soggySec: number;
  dizzySec: number;
  attackSec: number;
  thinkSec: number;
  /** Seconds worked at the current station; 0 while walking and on every job change. */
  workSec: number;
  /** Terribly Polite only: has bowed (and landed the double blow) in this encounter. */
  bowed: boolean;
  walker: Walker;
  assignment: JobAssignment;
}

export type CaptainWork = "none" | "patch" | "bail" | "swing" | "station" | "hook" | "dig";

interface HookState {
  active: boolean;
  /** 0..1 out, then back to 0. */
  t: number;
  returning: boolean;
  flotsamIndex: number;
}

export interface CaptainState {
  walker: Walker;
  stationPartId: number;
  aimDeg: number;
  grit: number;
  soggySec: number;
  hopSec: number;
  hopCooldownSec: number;
  swingSec: number;
  swingChargeSec: number;
  work: CaptainWork;
  /** Part being patched while `work` is "patch", else -1. */
  workPartId: number;
  hook: HookState;
}

// ---------------------------------------------------------------- run
export type ChartNodeKind = "fight" | "dig" | "oddity" | "harbour" | "finale";
type ChartNodeStatus = "ahead" | "chosen" | "done" | "passed";

export interface ChartNode {
  readonly id: string;
  readonly kind: ChartNodeKind;
  /** 1..3 thorns; 0 for harbours. */
  readonly danger: number;
  readonly rival: RivalId | null;
  readonly oddity: OddityId | null;
  status: ChartNodeStatus;
}

export interface ChartColumn {
  readonly region: number;
  readonly nodes: ChartNode[];
}

export interface RunStatsTally {
  shotsFired: number;
  floatsHoled: number;
  fightsWon: number;
  brawlsWon: number;
  chestsBanked: number;
  mealsEaten: number;
  timesSoggy: number;
  corksSpent: number;
  encounters: number;
}

/** Plain JSON data: this exact object is what gets saved. No Infinity, Map or class instances. */
export interface RunState {
  readonly seed: number;
  /** mulberry32 state. */
  rng: { value: number };
  readonly difficulty: DifficultyId;
  /** Ten columns: (encounter, encounter, harbour) x 3 regions, then the finale. */
  chart: ChartColumn[];
  /** Column being chosen or played, 0..9. */
  columnIndex: number;
  chosenNode: number;
  pips: number;
  scrap: number;
  grub: number;
  corks: number;
  water: number;
  raft: RaftState;
  crew: CrewMember[];
  nextCrewId: number;
  whistle: WhistleId;
  /** Finale progress survives a wash-up. */
  finaleStage: number;
  finaleTargetHp: number[];
  hintsSeen: HintId[];
  /** At the quay where a Cork left the raft. A voyage saved there carries on from there. */
  isAshore: boolean;
  tally: RunStatsTally;
  elapsedSec: number;
}

// ---------------------------------------------------------------- phase states
export type FlotsamKind = "crate" | "plank" | "fruit";

export interface Flotsam {
  active: boolean;
  kind: FlotsamKind;
  x: number;
  y: number;
  hooked: boolean;
}

export interface SailingState {
  totalSec: number;
  remainingSec: number;
  nextFlotsamSec: number;
  readonly flotsam: Flotsam[];
}

type ShotOwner = "captain" | "crew" | "rival";
export type ShotKind = "fruit" | "bigFruit" | "paperwork" | "barrel";

export interface Shot {
  active: boolean;
  owner: ShotOwner;
  kind: ShotKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ageSec: number;
  /** Crew and rival shots resolve at this age. 0 for captain shots, which use collision. */
  flightSec: number;
  landX: number;
  landY: number;
  willHit: boolean;
  /** Player part id for rival shots, DuelTarget index for crew shots, else -1. */
  targetId: number;
  damage: number;
}

export type DuelTargetKind = "hull" | "gun" | "stilt" | "winchPin";

/** Axis-aligned world-space box. x/y is the centre. */
export interface DuelTarget {
  readonly kind: DuelTargetKind;
  x: number;
  y: number;
  w: number;
  h: number;
  hp: number;
  maxHp: number;
  /** Seconds until this rival gun fires. Unused for other kinds. */
  reloadSec: number;
}

export interface Boarder {
  active: boolean;
  id: number;
  rival: RivalId;
  hp: number;
  attackSec: number;
  dizzySec: number;
  /** Seconds until it looks for the nearest animal again. */
  thinkSec: number;
  walker: Walker;
}

export interface DuelState {
  readonly rival: RivalId;
  readonly danger: number;
  readonly isFinale: boolean;
  elapsedSec: number;
  nerve: number;
  readonly nerveMax: number;
  readonly targets: DuelTarget[];
  readonly shots: Shot[];
  readonly boarders: Boarder[];
  nextBoarderId: number;
  nextWaveSec: number;
  boardersKnockedOut: number;
  /** Hushmoths: aim markers hidden while > 0. */
  dimSec: number;
  nextDimSec: number;
  /** Region 2 lighthouse beam centre, world x; -1 when absent. */
  beamX: number;
  /** Region 3: > 0 while the bell warns, then gustSec counts the gust itself. */
  gustWarnSec: number;
  gustSec: number;
  gustDir: 1 | -1;
  nextGustSec: number;
  retreatHoldSec: number;
  brawlUsed: boolean;
  /** `grapnelReady` has been emitted. */
  grapnelAnnounced: boolean;
  /** Finale only: seconds until each of Hester's barrel throwers fires. */
  readonly throwerSec: number[];
  /** Finale stage 2 survival clock and stage 3 pull meter (0..PULL_METER_SEC). */
  stageSec: number;
}

export type FighterSide = "ours" | "theirs";

export interface Fighter {
  readonly side: FighterSide;
  readonly isCaptain: boolean;
  /** CrewMember id for our crew, else -1. */
  readonly crewId: number;
  readonly species: SpeciesId | null;
  readonly rival: RivalId | null;
  x: number;
  vx: number;
  /** Height above the deck, px. */
  lift: number;
  vLift: number;
  hp: number;
  facing: 1 | -1;
  attackSec: number;
  stunSec: number;
  out: boolean;
  splashed: boolean;
}

export interface BrawlState {
  remainingSec: number;
  readonly fighters: Fighter[];
  chargeSec: number;
}

interface DigSpot {
  readonly x: number;
  readonly good: boolean;
  progress: number;
  dug: boolean;
}

export interface Goose {
  x: number;
  facing: 1 | -1;
  stunSec: number;
  hasChest: boolean;
}

interface FallingFruit {
  x: number;
  y: number;
  warnSec: number;
  active: boolean;
}

export interface DigState {
  remainingSec: number;
  /** Ground height above the beach per 64 px tile, in half-tiles. Neighbours differ by at most 2. */
  readonly ground: number[];
  captainX: number;
  captainVx: number;
  /** True once the captain has been inland. Until then nobody can cast off by mistake. */
  hasLanded: boolean;
  readonly helperIds: number[];
  readonly helperX: number[];
  readonly spots: DigSpot[];
  carried: number;
  banked: number;
  dizzySec: number;
  readonly geese: Goose[];
  readonly fruit: FallingFruit[];
  nextFruitSec: number;
}

interface OddityState {
  readonly id: OddityId;
  /** -1 until chosen. */
  chosen: number;
  outcomeText: string;
}

export interface CrewCandidate {
  readonly name: string;
  readonly species: SpeciesId;
  readonly trait: TraitId;
  readonly price: number;
  /** Works free until the next harbour (anti-softlock). */
  readonly free: boolean;
  hired: boolean;
}

export interface HarbourState {
  readonly region: number;
  /** A wash-up visit: no share-out, no new candidates. */
  readonly washedUp: boolean;
  shareOut: "due" | "full" | "short";
  readonly candidates: CrewCandidate[];
}

export interface BuildOp {
  readonly type: "place" | "dismantle";
  readonly part: PlacedPart;
  readonly pips: number;
  readonly scrap: number;
}

/** Lives for one stretch of building; cleared on every phase change. */
interface BuildSession {
  readonly undo: BuildOp[];
  /** Part ids bought in this session: refunded in full. */
  readonly fresh: number[];
}

interface ResultState {
  readonly outcome: "won" | "lost";
  readonly score: number;
  readonly headline: string;
  readonly cause: string;
}

export interface GameState {
  phase: PhaseId;
  overlay: OverlayId;
  phaseSec: number;
  run: RunState;
  captain: CaptainState;
  sailing: SailingState | null;
  duel: DuelState | null;
  brawl: BrawlState | null;
  dig: DigState | null;
  oddity: OddityState | null;
  harbour: HarbourState | null;
  result: ResultState | null;
  build: BuildSession;
  hint: HintId | null;
  hintSec: number;
  /** Jobs wanted for more than 4 s with nobody free. */
  unmetJob: JobId | null;
  unmetSec: number;
  godMode: boolean;
}

// ---------------------------------------------------------------- input to the simulation
export interface CaptainIntent {
  /** -1..1, moveY positive = down, exactly as in InputSnapshot. */
  moveX: number;
  moveY: number;
  /** Aim in degrees above the horizontal, or null to keep the current aim. */
  aimDeg: number | null;
  usePressed: boolean;
  workHeld: boolean;
  workPressed: boolean;
  specialPressed: boolean;
  hopPressed: boolean;
  /** Never true while Escape is down. */
  backHeld: boolean;
  fireHeld: boolean;
  firePressed: boolean;
}

export type GameCommand =
  | { readonly type: "newRun"; readonly seed: number; readonly difficulty: DifficultyId }
  | { readonly type: "continueRun"; readonly run: RunState }
  | { readonly type: "chooseNode"; readonly index: number }
  | { readonly type: "chooseOddity"; readonly option: number }
  | { readonly type: "leaveOddity" }
  | { readonly type: "whistle"; readonly whistle: WhistleId }
  | { readonly type: "openOverlay"; readonly overlay: "build" | "crew" }
  | { readonly type: "closeOverlay" }
  | {
      readonly type: "place";
      readonly kind: PartKind;
      readonly col: number;
      readonly row: number;
    }
  | { readonly type: "dismantle"; readonly partId: number }
  | { readonly type: "undoBuild" }
  | { readonly type: "payCrew"; readonly full: boolean }
  | { readonly type: "hire"; readonly index: number }
  | { readonly type: "buyGrub"; readonly amount: number }
  | { readonly type: "trade"; readonly direction: "pipsToScrap" | "scrapToPips" }
  | { readonly type: "repairAll" }
  | { readonly type: "castOff" }
  | { readonly type: "toTitle" };

export type CommandProblem =
  | RaftProblem
  | "wrongPhase"
  | "alreadyPaid"
  | "nobodyWaiting"
  | "notEnoughPips"
  | "notEnoughScrap"
  | "noBerth"
  | "payFirst"
  | "nothingToUndo"
  | "nothingToRepair"
  | "notSeaworthy";

// ---------------------------------------------------------------- events (audio, VFX, HUD, rumble)
export type SimEvent =
  | { readonly type: "phaseChanged"; readonly from: PhaseId; readonly to: PhaseId }
  | { readonly type: "overlayChanged"; readonly overlay: OverlayId }
  | {
      readonly type: "shotFired";
      readonly owner: ShotOwner;
      readonly heavy: boolean;
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: "shotLanded";
      readonly surface: "wood" | "piano" | "rival" | "water";
      readonly heavy: boolean;
      readonly damage: number;
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: "partChanged";
      readonly partId: number;
      readonly kind: PartKind;
      readonly change: "placed" | "removed" | "holed" | "sealed" | "wrecked" | "destroyed";
    }
  | { readonly type: "patchTick"; readonly partId: number; readonly byCaptain: boolean }
  | { readonly type: "whistled"; readonly whistle: WhistleId }
  | { readonly type: "jobChanged"; readonly crewId: number; readonly job: JobId }
  | {
      readonly type: "cheerChanged";
      readonly crewId: number;
      readonly amount: number;
      readonly cause: string;
    }
  | { readonly type: "ate"; readonly crewId: number }
  | { readonly type: "wentSoggy"; readonly crewId: number; readonly x: number; readonly y: number }
  | { readonly type: "fishedOut"; readonly crewId: number }
  | { readonly type: "popped"; readonly x: number; readonly y: number }
  | {
      readonly type: "hookThrown" | "hookCaught" | "hookMissed";
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: "gained";
      readonly pips: number;
      readonly scrap: number;
      readonly grub: number;
      readonly cause: string;
    }
  | {
      readonly type: "blow";
      readonly heavy: boolean;
      readonly x: number;
      readonly y: number;
      readonly knockedOut: boolean;
    }
  | { readonly type: "splash"; readonly x: number; readonly y: number }
  | { readonly type: "boardersIncoming"; readonly count: number }
  | { readonly type: "gunJammed"; readonly partId: number }
  | { readonly type: "gustWarning" | "gust"; readonly dir: 1 | -1 }
  | { readonly type: "dimmed"; readonly seconds: number }
  | { readonly type: "grapnelReady" }
  | { readonly type: "surrendered"; readonly rival: RivalId }
  | { readonly type: "finaleStage"; readonly stage: number }
  | { readonly type: "pullFilled" }
  | { readonly type: "chestDug"; readonly good: boolean; readonly x: number }
  | { readonly type: "chestBanked"; readonly count: number }
  | { readonly type: "tideBell" }
  | { readonly type: "swamped"; readonly corksLeft: number }
  | { readonly type: "hintShown"; readonly hint: HintId }
  | { readonly type: "chestStolen" }
  | { readonly type: "refused"; readonly problem: CommandProblem };

// ---------------------------------------------------------------- UI input and settings
export type DeviceKind = "gamepad" | "keyboardMouse";

/** Menu-side view of one frame. Direction flags include hold-to-repeat (280 ms, then 90 ms). */
export interface UiInput {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  confirm: boolean;
  cancel: boolean;
  secondaryPressed: boolean;
  secondaryHeldSec: number;
  tertiary: boolean;
  tabLeft: boolean;
  tabRight: boolean;
  modifierHeld: boolean;
  /** Logical screen coordinates, 0..1280 / 0..720. */
  pointerX: number;
  pointerY: number;
  pointerMoved: boolean;
}

export interface GameSettings {
  /** 0..10 */
  music: number;
  sfx: number;
  shake: boolean;
  wobble: boolean;
  difficulty: DifficultyId;
}

export type MusicMood = "quay" | "sailing" | "battle" | "brawl" | "dig" | "finale" | "silent";

// ---------------------------------------------------------------- art ids
export type PartLook = "whole" | "cracked" | "wrecked";
export type AnimalPose = "stand" | "step" | "climb" | "work" | "dizzy";
export type RivalPose = "stand" | "step" | "hit";
/** Two bakes of the same drawing, alternated at 6 fps for the hand-printed wobble. */
export type Pull = 0 | 1;
export type StripId = "sky" | "hills" | "orchard" | "landmark" | "waveBack" | "waveFront";
export type FaceId = "fine" | "hungry" | "glum" | "dizzy";
export type PropId =
  | "fruit"
  | "bigFruit"
  | "paperwork"
  | "ciderBarrel"
  | "landingMarker"
  | "crate"
  | "plank"
  | "driftFruit"
  | "chest"
  | "digMound"
  | "digHole"
  | "goose"
  | "gooseWithChest"
  | "weathervane"
  | "hook"
  | "ladle"
  | "cork"
  | "bellBuoy"
  | "sun"
  | "moon"
  | "gangplank"
  | "stopper"
  | "hester"
  | "hedge";
export type IconId =
  | JobId
  | "noPaws"
  | "pips"
  | "scrap"
  | "grub"
  | "thorn"
  | "fight"
  | "dig"
  | "oddity"
  | "harbour"
  | "finale"
  | "tick"
  | "cross"
  | "berth"
  | "float"
  | "weight"
  | "arrow"
  | "undo";
export type ArtId =
  | `part/${PartKind}/${PartLook}`
  | `animal/${SpeciesId}/${AnimalPose}/${Pull}`
  | `rival/${RivalId}/${RivalPose}`
  | `hull/${Exclude<RivalId, "wrens">}`
  | "hull/mill"
  | "hull/stilt"
  | "hull/stiltBroken"
  | "hull/pin"
  | "hull/pinBroken"
  | "hull/gun"
  | "hull/gunBroken"
  | `strip/${RegionId | "finale"}/${StripId}`
  | `face/${SpeciesId}/${FaceId}`
  | `prop/${PropId}`
  | `icon/${IconId}`;
