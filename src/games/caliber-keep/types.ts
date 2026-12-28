export type ChamberNumber = 1 | 2 | 3 | 4 | 5;

export type GungeoneerId = "marine" | "hunter" | "convict" | "pilot";

export type GunId =
  // 4 Starter sidearms
  | "marine-sidearm"
  | "rusty-sidearm"
  | "budget-revolver"
  | "rogue-special"
  // 8 Existing loot guns
  | "crossbow"
  | "sawed-off"
  | "ak-47"
  | "shotgun-full"
  | "laser-rifle"
  | "rpg-launcher"
  | "hexagun"
  | "scrambler"
  // +12 New loot guns (24 total, 20 loot)
  | "demon-head"
  | "proton-backpack"
  | "flamethrower"
  | "mega-douser"
  | "megahand"
  | "railgun"
  | "blasphemy"
  | "casey"
  | "magnum"
  | "thompson"
  | "sniper-rifle"
  | "shock-rifle";

export type GunFireMode = "projectile" | "beam" | "charge" | "melee";
export type GunReloadClass = "mag" | "revolver" | "shotgun" | "energy" | "crossbow";
export type GunAmmoBarStyle =
  "brass" | "shell" | "rocket" | "bolt" | "beam-gold" | "beam-cyan" | "melee";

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
  | "master-round"
  // +8 New passives (21 total)
  | "table-tech-sight"
  | "table-tech-rage"
  | "homing-bullets"
  | "heavy-bullets"
  | "frost-bullets"
  | "battery-bullets"
  | "alpha-bullets"
  | "cursed-bullets";

export type ActiveItemId =
  | "supply-drop"
  | "trusty-lockpicks"
  | "molotov"
  | "medkit"
  | "potion-of-lead-skin"
  | "bomb"
  // +4 New actives (10 total)
  | "ice-cube"
  | "double-vision"
  | "elder-blank"
  | "chaff-grenade";

export type SynergyId =
  | "kalibers-grip"
  | "heavy-artillery"
  | "table-flipper"
  | "lead-storm"
  // +8 New synergies (12 total)
  | "triple-gun-tech"
  | "ghost-busters"
  | "cryo-forge"
  | "storm-surge"
  | "deadeye-six"
  | "big-iron-bat"
  | "mob-boss"
  | "double-tap-rail";

export type EnemyKind =
  // 10 Existing
  | "bullet-kin"
  | "red-shotgun"
  | "blue-shotgun"
  | "bullet-bat"
  | "bookllet"
  | "blobulon"
  | "mini-blobulon"
  | "gun-nut"
  | "gun-cultist"
  | "chancellor"
  // +10 New Shellkin
  | "pinhead"
  | "rubber-kin"
  | "spent"
  | "cubulon"
  | "lead-maiden"
  | "veteran-kin"
  | "sniper-shell"
  | "phaser-spider"
  | "shelleton"
  | "chest-mimic"
  // +2 Boss helper minions
  | "beadie"
  | "dragun-knife";

export type BossKind =
  | "bullet-king"
  | "trigger-smiley"
  | "trigger-shades"
  | "gatling-gull"
  | "beholster"
  | "gorgun"
  | "cannonbalrog"
  | "kill-pillar"
  | "high-dragun";

export type BossEncounterId =
  | "bullet-king"
  | "trigger-twins"
  | "gatling-gull"
  | "beholster"
  | "gorgun"
  | "cannonbalrog"
  | "kill-pillars"
  | "high-dragun";

export type ChestRarity = "brown" | "blue" | "green" | "red" | "black";
export type RoomKind = "entry" | "combat" | "chest" | "shop" | "boss" | "secret" | "shrine" | "npc";
export type RoomShape =
  "rect" | "chamfered" | "l-north-east" | "l-south-west" | "t-north" | "bridge-arena";
export type ShrineKind = "dice" | "angel" | "cleanse";
export type NpcKind = "sell-creep" | "cursula";
export type AmmonomiconTab = "equipment" | "guns" | "items" | "enemies" | "bosses";
export type Facing6 = "n" | "ne" | "se" | "s" | "sw" | "nw";
export type Direction = "north" | "south" | "east" | "west";
export type GamePhase =
  "select" | "playing" | "boss-intro" | "map" | "paused" | "gameover" | "victory";
export type BreakableKind =
  "barrel" | "barrel-explosive" | "barrel-water" | "barrel-poison" | "crate" | "pot";
export type FloorDecalKind = "scorch" | "splinters" | "pot-shards" | "slime" | "brass-stain";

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
  readonly burstCount?: number;
  readonly bulletVisual:
    | "player-brass"
    | "player-cyan"
    | "player-magenta"
    | "player-rocket"
    | "player-bolt"
    | "player-electric"
    | "player-sword-beam";
  readonly casingKind: "brass" | "red" | "blue";
  readonly shakeAmount: number;
  readonly tier: ChestRarity;
  readonly fireMode: GunFireMode;
  readonly reloadClass: GunReloadClass;
  readonly ammoBarStyle: GunAmmoBarStyle;
  readonly chargeSec?: number;
  readonly beamColorHex?: string;
  readonly beamRange?: number;
  readonly beamElement?: "fire" | "energy" | "water";
  readonly curseBonus?: number;
  readonly lore: string;
  readonly hegemonyCost?: number;
}

export interface PassiveDef {
  readonly id: PassiveId;
  readonly name: string;
  readonly subtitle: string;
  readonly colorHex: string;
  readonly tier: ChestRarity;
  readonly curseBonus?: number;
  readonly lore: string;
}

export interface ActiveItemDef {
  readonly id: ActiveItemId;
  readonly name: string;
  readonly subtitle: string;
  readonly colorHex: string;
  readonly tier: ChestRarity;
  readonly chargeMax: number;
  readonly singleUse: boolean;
  readonly curseBonus?: number;
  readonly lore: string;
}

export interface SynergyDef {
  readonly id: SynergyId;
  readonly name: string;
  readonly subtitle: string;
  readonly requiredGun?: GunId;
  readonly requiredPassives: readonly PassiveId[];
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
  readonly startingActive: ActiveItemId | null;
  readonly summary: string;
}

export interface WeaponSlotState {
  readonly gunId: GunId;
  clip: number;
  reserve: number;
  holsterTimerSec: number;
}

export interface ActiveItemSlotState {
  readonly itemId: ActiveItemId;
  chargeCurrent: number;
  readonly chargeMax: number;
  readonly singleUse: boolean;
  consumed: boolean;
}

export interface TableState {
  readonly id: number;
  x: number;
  y: number;
  readonly orientation: "horizontal" | "vertical";
  box: RectBox;
  flipped: boolean;
  flipDir: Direction;
  hp: number;
  readonly maxHp: number;
  slideWear: number;
  broken: boolean;
}

export interface ChestState {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly rarity: ChestRarity;
  readonly rewardKind: "gun" | "passive" | "active";
  opened: boolean;
  broken: boolean;
  jammed: boolean;
  hp: number;
  isMimic: boolean;
  mimicRevealed: boolean;
  fuseTimerSec: number;
  fuseDoused: boolean;
}

export interface ShrineState {
  readonly id: number;
  readonly kind: ShrineKind;
  readonly x: number;
  readonly y: number;
  used: boolean;
  resultText?: string;
}

export interface NpcState {
  readonly id: number;
  readonly kind: NpcKind;
  readonly x: number;
  readonly y: number;
  itemsSold: number;
  speechText: string;
  speechTimerSec: number;
}

export interface CorpseState {
  readonly id: number;
  readonly kind: EnemyKind | BossKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rotation: number;
  vRot: number;
  facingX: number;
  ageSec: number;
  jammed: boolean;
}

export interface BeamState {
  readonly owner: "player" | "enemy";
  readonly sourceId: number;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly colorHex: string;
  readonly width: number;
  readonly element: "fire" | "energy" | "water" | "laser";
  readonly curving?: boolean;
}

export interface WalkableBreachState {
  x: number;
  y: number;
  facingX: number;
  animTime: number;
  nearbyGungeoneer: GungeoneerId | null;
  nearbyUnlockStand: boolean;
  nearKeepDoor: boolean;
  unlockNotice: string;
  unlockNoticeTimerSec: number;
}

export interface GunWheelState {
  open: boolean;
  selectedIndex: number;
  holdElapsedSec: number;
  timescale: number;
}

export interface ShopItemState {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly kind:
    "key" | "heart" | "heart-half" | "armor" | "blank" | "ammo" | "gun" | "passive" | "active";
  readonly label: string;
  readonly price: number;
  readonly gunId?: GunId;
  readonly passiveId?: PassiveId;
  readonly activeItemId?: ActiveItemId;
  purchased: boolean;
}

export interface BreakableState {
  readonly id: number;
  readonly kind: BreakableKind;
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
    | "spread-ammo-box"
    | "master-round"
    | "gun-drop"
    | "passive-drop"
    | "active-drop"
    | "junk";
  x: number;
  y: number;
  vx: number;
  vy: number;
  value: number;
  readonly gunId?: GunId;
  readonly gunClip?: number;
  readonly gunReserve?: number;
  readonly passiveId?: PassiveId;
  readonly bonusConsumed?: boolean;
  readonly activeItemId?: ActiveItemId;
  readonly activeCharge?: number;
  readonly label?: string;
  collected: boolean;
  magnetized: boolean;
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
  telegraphSec: number;
  telegraphDurationSec: number;
  chargeDirX: number;
  chargeDirY: number;
  dodgeRollSec: number;
  dodgeDirX: number;
  dodgeDirY: number;
  burnSec: number;
  poisonSec: number;
  hostile: boolean;
  hitFlashSec: number;
  stunSec: number;
  enraged: boolean;
  alive: boolean;
  animTime: number;
  jammed: boolean;
  chillSec: number;
  airborneSec: number;
  airborneDurationSec: number;
  leapStartX: number;
  leapStartY: number;
  leapTargetX: number;
  leapTargetY: number;
  shellClosed: boolean;
  skullReviveSec: number;
  phase: 1 | 2;
  darknessSec: number;
  petrifyFlashSec: number;
  sniperSightX: number;
  sniperSightY: number;
  sniperSightActive: boolean;
  heartExposedSec: number;
}

export interface ProjectileState {
  readonly id: number;
  readonly owner: "player" | "enemy";
  x: number;
  y: number;
  vx: number;
  vy: number;
  readonly originX?: number;
  readonly originY?: number;
  readonly radius: number;
  readonly damage: number;
  readonly knockback: number;
  readonly visual:
    | "enemy-red"
    | "enemy-orange"
    | "enemy-magenta"
    | "enemy-large"
    | "enemy-jammed"
    | "player-brass"
    | "player-cyan"
    | "player-magenta"
    | "player-rocket"
    | "player-bolt"
    | "player-electric"
    | "player-thrown-gun"
    | "player-sword-beam";
  pierceLeft: number;
  bouncesLeft: number;
  readonly homingStrength: number;
  readonly explosiveRadius: number;
  readonly splitOnImpact: boolean;
  readonly splitIntoEnemyRing?: boolean;
  readonly canHex?: boolean;
  readonly jammed?: boolean;
  readonly chills?: boolean;
  readonly electrifies?: boolean;
  readonly pauseRedirectSec?: number;
  readonly curveRadPerSec?: number;
  readonly thrownGunId?: GunId;
  ageSec: number;
  readonly maxAgeSec: number;
  alive: boolean;
}

export interface HazardState {
  readonly id: number;
  readonly kind:
    "fire" | "water" | "poison" | "oil" | "electric-water" | "missile-target" | "dragun-pocket";
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  timerSec: number;
  readonly durationSec: number;
  alive: boolean;
}

export interface SummonSigilState {
  readonly id: number;
  readonly kind: EnemyKind;
  readonly x: number;
  readonly y: number;
  timerSec: number;
  readonly durationSec: number;
  alive: boolean;
}

interface FloorDecalState {
  readonly id: number;
  readonly kind: FloorDecalKind;
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly scale: number;
}

export interface SecretWallState {
  readonly dir: Direction;
  readonly x: number;
  readonly y: number;
  hp: number;
  revealed: boolean;
  opened: boolean;
}

export interface CompanionState {
  readonly kind: "dog";
  x: number;
  y: number;
  facingX: number;
  animTime: number;
  barkTimerSec: number;
  digging: boolean;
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
  readonly shape: RoomShape;
  readonly cols: number;
  readonly rows: number;
  readonly width: number;
  readonly height: number;
  readonly pits: readonly TileRect[];
  readonly pillars: readonly TileRect[];
  readonly pillarBoxes: readonly RectBox[];
  readonly pitBoxes: readonly RectBox[];
  readonly voidBoxes: readonly RectBox[];
  readonly iceBoxes: readonly RectBox[];
  readonly shopCounterBox: RectBox | null;
  readonly doors: readonly DoorConnection[];
  readonly hasTeleporter: boolean;
  readonly hasHeartDispenser: boolean;
  readonly chestRewardKind?: "gun" | "passive" | "active";
  readonly secretTargetRoomId?: number;
  readonly seed: number;
  visited: boolean;
  cleared: boolean;
  locked: boolean;
  enemiesSpawned: boolean;
  waveIndex: number;
  waveCount: number;
  pillarDamage: number[];
  tables: TableState[];
  chests: ChestState[];
  shrines: ShrineState[];
  npcs: NpcState[];
  corpses: CorpseState[];
  shopItems: ShopItemState[];
  breakables: BreakableState[];
  pickups: PickupState[];
  decals: FloorDecalState[];
  secretWall: SecretWallState | null;
  elevatorOpen: boolean;
}

export interface ChamberFloor {
  readonly chamber: ChamberNumber;
  readonly name: string;
  readonly seed: number;
  readonly bossEncounter: BossEncounterId;
  readonly shopDiscountApplied: boolean;
  readonly rooms: readonly RoomData[];
  readonly entryRoomId: number;
  readonly bossRoomId: number;
  readonly shopRoomId: number;
  readonly secretRoomId: number | null;
  readonly shrineRoomId: number | null;
  readonly npcRoomId: number | null;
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
  previousWeaponIndex: number;
  passives: PassiveId[];
  activeItems: ActiveItemSlotState[];
  activeItemIndex: number;
  activeSynergies: SynergyId[];
  junkCount: number;
  curse: number;
  coolness: number;
  burnMeter: number;
  pitFallSec: number;
  chargeSec: number;
  emptyThrowChargeSec: number;
  doubleVisionSec: number;
  tableSightSec: number;
  tableRageSec: number;
  petrifiedSec: number;
  chaffStealReady: boolean;
  recoilKick: number;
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
  leadSkinSec: number;
  tableSliding: boolean;
  hitFlashSec: number;
  animTime: number;
  footstepTimerSec: number;
}

export interface InteractPrompt {
  readonly x: number;
  readonly y: number;
  readonly label: string;
  readonly kind:
    | "table"
    | "chest"
    | "shop"
    | "elevator"
    | "pickup"
    | "heart-dispenser"
    | "shrine"
    | "npc-sell"
    | "npc-cursula"
    | "breach-char"
    | "breach-unlock"
    | "breach-door";
  readonly targetId: number;
  readonly affordable: boolean;
}

export interface BannerState {
  readonly title: string;
  readonly subtitle: string;
  readonly accentHex: string;
  readonly iconKind?: "gun" | "passive" | "active" | "synergy" | "chamber";
  readonly iconId?: string;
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
  readonly fireJustPressed?: boolean;
  readonly fireReleased?: boolean;
  readonly dodgeJustPressed: boolean;
  readonly interactJustPressed: boolean;
  readonly reloadJustPressed: boolean;
  readonly blankJustPressed: boolean;
  readonly activeItemJustPressed?: boolean;
  readonly swapWeaponDelta: -1 | 0 | 1;
  readonly quickSwapJustPressed?: boolean;
  readonly dropGunJustPressed?: boolean;
  readonly selectWeaponIndex?: number;
}

export type SimEvent =
  | {
      readonly type: "gun-fire";
      readonly gunId: GunId;
      readonly x: number;
      readonly y: number;
      readonly shake: number;
      readonly aimAngle?: number;
    }
  | { readonly type: "dry-fire"; readonly x: number; readonly y: number }
  | { readonly type: "weapon-swap"; readonly gunId: GunId }
  | { readonly type: "reload-start"; readonly reloadClass?: GunReloadClass }
  | { readonly type: "reload-complete"; readonly reloadClass?: GunReloadClass }
  | { readonly type: "dodge-start"; readonly x: number; readonly y: number }
  | { readonly type: "dodge-land"; readonly x: number; readonly y: number }
  | { readonly type: "footstep"; readonly x: number; readonly y: number }
  | { readonly type: "blank-blast"; readonly x: number; readonly y: number }
  | {
      readonly type: "active-item-use";
      readonly itemId: ActiveItemId;
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: "active-result";
      readonly itemId: ActiveItemId;
      readonly result: "success" | "jam" | "reflect";
      readonly x: number;
      readonly y: number;
    }
  | { readonly type: "table-flip"; readonly x: number; readonly y: number }
  | { readonly type: "table-slide"; readonly x: number; readonly y: number }
  | { readonly type: "table-break"; readonly x: number; readonly y: number }
  | {
      readonly type: "enemy-hit";
      readonly x: number;
      readonly y: number;
      readonly colorHex: string;
    }
  | {
      readonly type: "enemy-fire";
      readonly x: number;
      readonly y: number;
      readonly aimAngle: number;
      readonly enemyKind?: EnemyKind | BossKind;
    }
  | {
      readonly type: "enemy-kill";
      readonly x: number;
      readonly y: number;
      readonly isBoss: boolean;
      readonly enemyKind?: EnemyKind | BossKind;
    }
  | {
      readonly type: "enemy-vocal";
      readonly cue: "kin" | "shotgun" | "blob" | "book" | "bat" | "sniper-lock" | "mimic";
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: "boss-cue";
      readonly cue:
        | "king-laugh"
        | "twins-whistle"
        | "twins-rage"
        | "gull-squawk"
        | "gull-spinup"
        | "beholster-beam"
        | "gorgun-shriek"
        | "dragun-roar";
      readonly x: number;
      readonly y: number;
    }
  | {
      readonly type: "player-hit";
      readonly x: number;
      readonly y: number;
      readonly armorBroken?: boolean;
    }
  | { readonly type: "pit-fall"; readonly x: number; readonly y: number }
  | { readonly type: "burn-extinguish"; readonly x: number; readonly y: number }
  | {
      readonly type: "pickup";
      readonly kind: PickupState["kind"];
      readonly x: number;
      readonly y: number;
    }
  | { readonly type: "chest-open"; readonly x: number; readonly y: number }
  | { readonly type: "shop-buy"; readonly x: number; readonly y: number }
  | { readonly type: "shop-error"; readonly x: number; readonly y: number }
  | { readonly type: "bello-speak"; readonly text: string; readonly angry: boolean }
  | { readonly type: "bullet-ricochet"; readonly x: number; readonly y: number }
  | { readonly type: "pillar-chip"; readonly x: number; readonly y: number }
  | {
      readonly type: "goop-splash";
      readonly kind: "water" | "poison" | "oil" | "electric";
      readonly x: number;
      readonly y: number;
    }
  | { readonly type: "pot-shatter"; readonly x: number; readonly y: number }
  | { readonly type: "heart-dispenser-use"; readonly x: number; readonly y: number }
  | {
      readonly type: "shrine-use";
      readonly kind: ShrineKind;
      readonly x: number;
      readonly y: number;
    }
  | { readonly type: "gun-throw"; readonly gunId: GunId; readonly x: number; readonly y: number }
  | {
      readonly type: "melee-swing";
      readonly gunId: GunId;
      readonly x: number;
      readonly y: number;
      readonly aimAngle: number;
      readonly deflected: boolean;
    }
  | {
      readonly type: "mag-eject";
      readonly kind: "brass" | "red" | "blue";
      readonly x: number;
      readonly y: number;
      readonly facingX: number;
    }
  | { readonly type: "room-lock" }
  | { readonly type: "room-clear" }
  | { readonly type: "door-open" }
  | { readonly type: "teleporter-warp"; readonly x: number; readonly y: number }
  | { readonly type: "secret-open"; readonly x: number; readonly y: number }
  | { readonly type: "synergy-unlock"; readonly synergyId: SynergyId; readonly name: string }
  | {
      readonly type: "world-popup";
      readonly text: string;
      readonly x: number;
      readonly y: number;
      readonly colorHex: string;
    }
  | {
      readonly type: "boss-intro";
      readonly title: string;
      readonly subtitle: string;
      readonly quote?: string;
      readonly bossEncounter?: BossEncounterId;
    }
  | { readonly type: "boss-defeated"; readonly flawless: boolean }
  | { readonly type: "explosion"; readonly x: number; readonly y: number; readonly radius: number }
  | { readonly type: "casing-bounce" }
  | { readonly type: "chamber-enter"; readonly chamber: ChamberNumber };

export interface GungeonRecords {
  readonly bestScore: number;
  readonly bestChamber: number;
  readonly totalKills: number;
  readonly runsWon: number;
  readonly masterRoundsBest: number;
  readonly hegemonyCredits: number;
  readonly unlockedGuns: readonly GunId[];
  readonly discoveredGuns: readonly GunId[];
  readonly discoveredPassives: readonly PassiveId[];
  readonly discoveredActives: readonly ActiveItemId[];
  readonly discoveredEnemies: readonly EnemyKind[];
  readonly discoveredBosses: readonly BossKind[];
}
