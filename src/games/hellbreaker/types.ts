export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type GameMode = "title" | "playing" | "paused" | "victory" | "defeat";

export type InputMode = "keyboard-mouse" | "gamepad";

export type EnemyKind = "imp-stalker" | "hell-knight";

export type EnemyAiState =
  "idle" | "advance" | "windup-green" | "windup-red" | "attack" | "staggered" | "embedded" | "dead";

export type ProjectileKind = "green-surge" | "red-fire" | "reflected-surge";

export type PickupKind = "health" | "armor" | "shells";

export type ShieldState =
  "ready" | "raising" | "blocking" | "thrown" | "embedded" | "recalling" | "guard-broken";

export type SlayerPortraitMood = "neutral" | "firing" | "parry" | "hurt" | "critical" | "victory";

export interface FrameInput {
  readonly moveX: number;
  readonly moveY: number;
  readonly yawDelta: number;
  readonly pitchDelta: number;
  readonly fireHeld: boolean;
  readonly fireJustPressed: boolean;
  readonly blockHeld: boolean;
  readonly blockJustPressed: boolean;
  readonly shieldThrowJustPressed: boolean;
  readonly meleeJustPressed: boolean;
  readonly jumpJustPressed: boolean;
}

export interface ArenaObstacle {
  readonly id: string;
  readonly kind: "pillar" | "barricade";
  readonly x: number;
  readonly z: number;
  readonly halfW: number;
  readonly halfD: number;
  readonly height: number;
}

export interface BrazierPlacement {
  readonly x: number;
  readonly z: number;
  readonly height: number;
}

export interface WaveSpawnEntry {
  readonly kind: EnemyKind;
  readonly x: number;
  readonly z: number;
}

export interface PlayerState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly grounded: boolean;
  readonly sprinting: boolean;
  readonly stridePhase: number;
  readonly moveSpeedNorm: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly armor: number;
  readonly maxArmor: number;
  readonly shells: number;
  readonly maxShells: number;
  readonly shieldState: ShieldState;
  readonly shieldHp: number;
  readonly maxShieldHp: number;
  readonly shieldRaiseProgress: number;
  readonly guardBreakTimer: number;
  readonly parryWindowTimer: number;
  readonly parryFlashTimer: number;
  readonly meleeCharges: number;
  readonly maxMeleeCharges: number;
  readonly meleeRechargeProgress: number;
  readonly meleeComboStep: 0 | 1 | 2 | 3;
  readonly meleeAnimTimer: number;
  readonly meleeAnimDuration: number;
  readonly shotgunCooldown: number;
  readonly shotgunRecoil: number;
  readonly muzzleFlashTimer: number;
  readonly hitMarkerTimer: number;
  readonly killMarkerTimer: number;
  readonly damageFlashTimer: number;
  readonly damageDirectionRad: number;
  readonly cameraFovRad: number;
  readonly screenShake: number;
  readonly portraitMood: SlayerPortraitMood;
}

export interface ThrownShieldState {
  readonly active: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly spinAngle: number;
  readonly embeddedEnemyId: number | null;
  readonly embedTimer: number;
  readonly recalling: boolean;
  readonly traveledDist: number;
}

export interface EnemyState {
  readonly id: number;
  readonly kind: EnemyKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly radius: number;
  readonly height: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly aiState: EnemyAiState;
  readonly stateTimer: number;
  readonly hitFlashTimer: number;
  readonly burningTimer: number;
  readonly staggerTimer: number;
  readonly walkPhase: number;
}

export interface ProjectileState {
  readonly id: number;
  readonly kind: ProjectileKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly radius: number;
  readonly damage: number;
  readonly life: number;
  readonly ownerEnemyId: number | null;
}

export interface PickupState {
  readonly id: number;
  readonly kind: PickupKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly amount: number;
  readonly life: number;
  readonly bobPhase: number;
}

export type SimEvent =
  | {
      readonly kind: "shotgun-fire";
      readonly origin: Vec3;
      readonly target: Vec3;
      readonly hit: boolean;
    }
  | { readonly kind: "shotgun-dry" }
  | { readonly kind: "shield-raise" }
  | { readonly kind: "shield-block"; readonly absorbed: number; readonly guardBroken: boolean }
  | { readonly kind: "shield-parry"; readonly position: Vec3; readonly reflected: boolean }
  | { readonly kind: "shield-throw"; readonly origin: Vec3 }
  | { readonly kind: "shield-embed"; readonly position: Vec3 }
  | { readonly kind: "shield-catch" }
  | {
      readonly kind: "melee-swing";
      readonly comboStep: 1 | 2 | 3;
      readonly hit: boolean;
      readonly position: Vec3;
    }
  | { readonly kind: "player-jump" }
  | { readonly kind: "player-land"; readonly heavy: boolean; readonly position: Vec3 }
  | { readonly kind: "player-footstep"; readonly sprinting: boolean }
  | { readonly kind: "player-damage"; readonly amount: number; readonly angleRad: number }
  | { readonly kind: "enemy-telegraph-green"; readonly position: Vec3; readonly pan: number }
  | {
      readonly kind: "enemy-hit";
      readonly position: Vec3;
      readonly enemyKind: EnemyKind;
      readonly killed: boolean;
      readonly burningKill: boolean;
    }
  | { readonly kind: "pickup-collected"; readonly pickupKind: PickupKind; readonly amount: number }
  | { readonly kind: "wave-started"; readonly wave: number }
  | { readonly kind: "run-victory" }
  | { readonly kind: "run-defeat" };

export interface HellbreakerRecords {
  readonly bestScore: number;
  readonly bestWave: number;
  readonly fastestClearSec: number;
  readonly totalParries: number;
}

export interface SimSnapshot {
  readonly worldRevision: number;
  readonly mode: GameMode;
  readonly wave: number;
  readonly totalWaves: number;
  readonly enemiesRemaining: number;
  readonly enemiesKilled: number;
  readonly parriesCount: number;
  readonly score: number;
  readonly elapsedSec: number;
  readonly hitstopTimer: number;
  readonly slowMoTimer: number;
  readonly timeScale: number;
  readonly visualClockSec: number;
  readonly player: PlayerState;
  readonly thrownShield: ThrownShieldState;
  readonly enemies: readonly EnemyState[];
  readonly projectiles: readonly ProjectileState[];
  readonly pickups: readonly PickupState[];
}

export interface HellbreakerHudActions {
  readonly onStartRun: () => void;
  readonly onResume: () => void;
  readonly onRestart: () => void;
  readonly onReturnToTitle: () => void;
  readonly onReturnToLauncher: () => void;
  readonly onToggleMute: () => void;
}

export interface HudMenuNavInput {
  readonly up: boolean;
  readonly down: boolean;
  readonly left: boolean;
  readonly right: boolean;
  readonly confirm: boolean;
  readonly cancel: boolean;
}

export interface HellbreakerHudRenderState {
  readonly snapshot: SimSnapshot;
  readonly inputMode: InputMode;
  readonly records: HellbreakerRecords;
  readonly pointerLocked: boolean;
  readonly muted: boolean;
  readonly waveBannerText: string | null;
  readonly waveBannerTimer: number;
  readonly toastText: string | null;
}

export interface HellbreakerDebugState extends Record<string, unknown> {
  readonly mode: GameMode;
  readonly inputMode: InputMode;
  readonly frozen: boolean;
  readonly worldRevision: number;
  readonly wave: number;
  readonly totalWaves: number;
  readonly enemiesRemaining: number;
  readonly enemiesKilled: number;
  readonly parriesCount: number;
  readonly score: number;
  readonly hp: number;
  readonly armor: number;
  readonly shells: number;
  readonly shieldState: ShieldState;
  readonly shieldHp: number;
  readonly meleeCharges: number;
  readonly playerPos: Vec3;
  readonly playerYaw: number;
  readonly playerPitch: number;
  readonly activeLights: number;
  readonly controlsGuideOpen: boolean;
  readonly pointerLocked: boolean;
  readonly muted: boolean;
}
