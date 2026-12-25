export type GungeoneerId = "marine" | "hunter" | "convict" | "pilot";
export type GunId =
  | "marine-sidearm"
  | "rusty-sidearm"
  | "budget-revolver"
  | "rogue-special"
  | "crossbow"
  | "sawed-off"
  | "ak-47"
  | "shotgun-full"
  | "laser-rifle"
  | "rpg-launcher"
  | "hexagun"
  | "scrambler";
export type PassiveId =
  | "military-training"
  | "dog-sense"
  | "enraging-photo"
  | "disarming-personality"
  | "heart-holster"
  | "fat-bullets"
  | "scope"
  | "shotgun-coffee"
  | "omega-bullets"
  | "table-tech-blank"
  | "bouncy-bullets"
  | "armor-vest"
  | "master-round";
export type EnemyKind =
  | "bullet-kin"
  | "red-shotgun"
  | "blue-shotgun"
  | "bullet-bat"
  | "bookllet"
  | "blobulon"
  | "mini-blobulon"
  | "gun-nut"
  | "gun-cultist";
export type BossKind = "bullet-king" | "trigger-smiley" | "trigger-shades" | "gatling-gull";
export type ChestRarity = "brown" | "blue" | "green" | "red" | "black";
export type RoomKind = "entry" | "combat" | "chest" | "shop" | "boss";
export type Direction = "north" | "south" | "east" | "west";
export type GamePhase =
  "select" | "playing" | "boss-intro" | "map" | "paused" | "gameover" | "victory";

export interface RectBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface TileRect {
  readonly col: number;
  readonly row: number;
  readonly w: number;
  readonly h: number;
}

export interface GunDef {
  readonly id: GunId;
  readonly name: string;
  readonly subtitle: string;
  readonly infiniteReserve: boolean;
  readonly clipSize: number;
  readonly maxReserve: number;
  readonly fireCooldownSec: number;
  readonly reloadSec: number;
  readonly damage: number;
  readonly bulletSpeed: number;
  readonly bulletRadius: number;
  readonly pelletCount: number;
  readonly spreadRad: number;
  readonly knockback: number;
  readonly pierceCount: number;
  readonly bounceCount: number;
  readonly homingStrength: number;
  readonly explosiveRadius: number;
  readonly splitOnImpact: boolean;
  readonly bulletVisual:
    "player-brass" | "player-cyan" | "player-magenta" | "player-rocket" | "player-bolt";
  readonly casingKind: "brass" | "red" | "blue";
  readonly shakeAmount: number;
  readonly tier: ChestRarity;
}

export interface PassiveDef {
  readonly id: PassiveId;
  readonly name: string;
  readonly subtitle: string;
  readonly colorHex: string;
  readonly tier: ChestRarity;
}

export interface GungeoneerDef {
  readonly id: GungeoneerId;
  readonly name: string;
  readonly title: string;
  readonly accentHex: string;
  readonly maxHalfHearts: number;
  readonly startingArmor: number;
  readonly startingKeys: number;
  readonly startingGuns: readonly GunId[];
  readonly startingPassive: PassiveId;
  readonly summary: string;
}

export interface WeaponSlotState {
  readonly gunId: GunId;
  clip: number;
  reserve: number;
  holsterTimerSec: number;
}

export interface TableState {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly orientation: "horizontal" | "vertical";
  readonly box: RectBox;
  flipped: boolean;
  flipDir: Direction;
  hp: number;
  readonly maxHp: number;
  broken: boolean;
}

export interface ChestState {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly rarity: ChestRarity;
  readonly rewardKind: "gun" | "passive";
  opened: boolean;
  broken: boolean;
  hp: number;
}

export interface ShopItemState {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly kind: "key" | "heart" | "blank" | "ammo" | "gun" | "passive";
  readonly label: string;
  readonly price: number;
  readonly gunId?: GunId;
  readonly passiveId?: PassiveId;
  purchased: boolean;
}

export interface BreakableState {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  hp: number;
  broken: boolean;
}

export interface PickupState {
  readonly id: number;
  readonly kind:
    | "heart-full"
    | "heart-half"
    | "armor"
    | "blank"
    | "key"
    | "casing"
    | "ammo-box"
    | "master-round"
    | "gun-drop"
    | "passive-drop";
  x: number;
  y: number;
  vx: number;
  vy: number;
  value: number;
  readonly gunId?: GunId;
  readonly passiveId?: PassiveId;
  readonly label?: string;
  collected: boolean;
  ageSec: number;
}

export interface EnemyState {
  readonly id: number;
  readonly kind: EnemyKind | BossKind;
  readonly isBoss: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  readonly radius: number;
  hp: number;
  maxHp: number;
  facingX: number;
  aimAngle: number;
  stateTimer: number;
  attackCooldown: number;
  attackIndex: number;
  hitFlashSec: number;
  stunSec: number;
  enraged: boolean;
  alive: boolean;
  animTime: number;
}

export interface ProjectileState {
  readonly id: number;
  readonly owner: "player" | "enemy";
  x: number;
  y: number;
  vx: number;
  vy: number;
  readonly radius: number;
  readonly damage: number;
  readonly visual:
    | "enemy-red"
    | "enemy-orange"
    | "enemy-magenta"
    | "enemy-large"
    | "player-brass"
    | "player-cyan"
    | "player-magenta"
    | "player-rocket"
    | "player-bolt";
  pierceLeft: number;
  bouncesLeft: number;
  readonly homingStrength: number;
  readonly explosiveRadius: number;
  readonly splitOnImpact: boolean;
  readonly splitIntoEnemyRing?: boolean;
  ageSec: number;
  readonly maxAgeSec: number;
  alive: boolean;
}

export interface HazardState {
  readonly id: number;
  readonly kind: "fire" | "missile-target";
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  timerSec: number;
  readonly durationSec: number;
  alive: boolean;
}

export interface ShellCasingState {
  readonly id: number;
  readonly kind: "brass" | "red" | "blue";
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotation: number;
  vRot: number;
  lifeSec: number;
}

export interface DoorConnection {
  readonly dir: Direction;
  readonly targetRoomId: number;
  readonly isBossDoor: boolean;
}

export interface RoomData {
  readonly id: number;
  readonly gridX: number;
  readonly gridY: number;
  readonly kind: RoomKind;
  readonly cols: number;
  readonly rows: number;
  readonly width: number;
  readonly height: number;
  readonly pits: readonly TileRect[];
  readonly pillars: readonly TileRect[];
  readonly pillarBoxes: readonly RectBox[];
  readonly pitBoxes: readonly RectBox[];
  readonly shopCounterBox: RectBox | null;
  readonly doors: readonly DoorConnection[];
  readonly hasTeleporter: boolean;
  readonly chestRewardKind?: "gun" | "passive";
  readonly seed: number;
  visited: boolean;
  cleared: boolean;
  locked: boolean;
  enemiesSpawned: boolean;
  tables: TableState[];
  chests: ChestState[];
  shopItems: ShopItemState[];
  breakables: BreakableState[];
  pickups: PickupState[];
  elevatorOpen: boolean;
}

export interface ChamberFloor {
  readonly chamber: 1 | 2 | 3;
  readonly name: string;
  readonly seed: number;
  readonly shopDiscountApplied: boolean;
  readonly rooms: readonly RoomData[];
  readonly entryRoomId: number;
  readonly bossRoomId: number;
  readonly shopRoomId: number;
}

export interface PlayerState {
  readonly gungeoneerId: GungeoneerId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  safeX: number;
  safeY: number;
  aimAngle: number;
  facingX: number;
  halfHearts: number;
  maxHalfHearts: number;
  armor: number;
  blanks: number;
  keys: number;
  casings: number;
  weapons: WeaponSlotState[];
  activeWeaponIndex: number;
  passives: PassiveId[];
  fireCooldownSec: number;
  isReloading: boolean;
  reloadElapsedSec: number;
  reloadDurationSec: number;
  isRolling: boolean;
  rollElapsedSec: number;
  rollDirX: number;
  rollDirY: number;
  rollBufferSec: number;
  fireBufferSec: number;
  invulnSec: number;
  rageSec: number;
  hitFlashSec: number;
  animTime: number;
}

export interface InteractPrompt {
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly kind: "table" | "chest" | "shop" | "elevator" | "pickup";
  readonly targetId: number;
  readonly affordable: boolean;
}

export interface BannerState {
  readonly title: string;
  readonly subtitle: string;
  readonly accentHex: string;
  remainingSec: number;
  readonly durationSec: number;
}

export interface BlankWaveState {
  readonly x: number;
  readonly y: number;
  radius: number;
  readonly maxRadius: number;
  ageSec: number;
  readonly durationSec: number;
}

export interface SimInput {
  readonly moveX: number;
  readonly moveY: number;
  readonly aimAngle: number;
  readonly fireHeld: boolean;
  readonly dodgeJustPressed: boolean;
  readonly interactJustPressed: boolean;
  readonly reloadJustPressed: boolean;
  readonly blankJustPressed: boolean;
  readonly swapWeaponDelta: -1 | 0 | 1;
}

export type SimEvent =
  | {
      readonly type: "gun-fire";
      readonly gunId: GunId;
      readonly x: number;
      readonly y: number;
      readonly shake: number;
    }
  | { readonly type: "reload-start" }
  | { readonly type: "reload-complete" }
  | { readonly type: "dodge-start"; readonly x: number; readonly y: number }
  | { readonly type: "dodge-land"; readonly x: number; readonly y: number }
  | { readonly type: "blank-blast"; readonly x: number; readonly y: number }
  | { readonly type: "table-flip"; readonly x: number; readonly y: number }
  | { readonly type: "table-break"; readonly x: number; readonly y: number }
  | {
      readonly type: "enemy-hit";
      readonly x: number;
      readonly y: number;
      readonly colorHex: string;
    }
  | {
      readonly type: "enemy-kill";
      readonly x: number;
      readonly y: number;
      readonly isBoss: boolean;
    }
  | { readonly type: "player-hit"; readonly x: number; readonly y: number }
  | {
      readonly type: "pickup";
      readonly kind: PickupState["kind"];
      readonly x: number;
      readonly y: number;
    }
  | { readonly type: "chest-open"; readonly x: number; readonly y: number }
  | { readonly type: "shop-buy"; readonly x: number; readonly y: number }
  | { readonly type: "room-lock" }
  | { readonly type: "room-clear" }
  | { readonly type: "boss-intro"; readonly title: string; readonly subtitle: string }
  | { readonly type: "boss-defeated"; readonly flawless: boolean }
  | { readonly type: "explosion"; readonly x: number; readonly y: number; readonly radius: number }
  | { readonly type: "casing-bounce" }
  | { readonly type: "chamber-enter"; readonly chamber: 1 | 2 | 3 };

export interface GungeonRecords {
  readonly bestScore: number;
  readonly bestChamber: number;
  readonly totalKills: number;
  readonly runsWon: number;
  readonly masterRoundsBest: number;
}
