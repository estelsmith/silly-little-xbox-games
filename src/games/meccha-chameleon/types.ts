export type GameRole = "hider" | "seeker";

export type StageId = "party-mansion" | "barn-studio" | "backrooms-lounge";

export type GameMode = "title" | "prep" | "hunt" | "reveal" | "paused";

export type ActiveOverlay = "none" | "paint" | "pose";

export type ChameleonPoseId =
  | "stand"
  | "balloon-ball"
  | "flat-plank"
  | "prone-sphinx"
  | "wall-hug"
  | "box-crouch"
  | "starfish"
  | "statue";

export type BodyZoneId = "head" | "torso" | "leftArm" | "rightArm" | "leftLeg" | "rightLeg";

export type PaintTargetZone = "all" | BodyZoneId;

export type PatternStampId =
  "solid" | "stripes" | "checker" | "brick" | "spots" | "wood" | "gradient" | "smiley";

export type BrushSizeId = "small" | "medium" | "large";

export type PaintFocusSection =
  "swatch" | "pattern" | "zone" | "brush" | "hue" | "sat" | "val" | "roughness" | "reset";

export type RankGrade = "S" | "A" | "B" | "C";

export type InputMode = "xbox" | "keyboard-mouse";

export interface RgbColor {
  readonly r: number; // 0..255
  readonly g: number; // 0..255
  readonly b: number; // 0..255
}

export interface HsvColor {
  readonly h: number; // 0..360
  readonly s: number; // 0..1
  readonly v: number; // 0..1
}

export interface PaintLayerOp {
  readonly kind: "fill" | "pattern" | "stroke";
  readonly zone: PaintTargetZone;
  readonly colorHex: string; // "#RRGGBB"
  readonly secondaryHex?: string; // used by pattern stamps
  readonly pattern?: PatternStampId;
  readonly u?: number; // 0..1 atlas coordinate for "stroke"
  readonly v?: number; // 0..1 atlas coordinate for "stroke"
  readonly radiusUv?: number; // 0.015..0.12 for "stroke"
}

export interface ChameleonPaintState {
  readonly baseHex: string;
  readonly zoneHex: Record<BodyZoneId, string>;
  readonly zonePattern: Record<BodyZoneId, PatternStampId>;
  readonly baseZoneHex?: Record<BodyZoneId, string>;
  readonly baseZoneSecondaryHex?: Partial<Record<BodyZoneId, string>>;
  readonly baseZonePattern?: Record<BodyZoneId, PatternStampId>;
  readonly roughness: number; // 0.0 (glossy latex) .. 0.95 (matte)
  readonly ops: readonly PaintLayerOp[]; // bounded history (max 64)
  readonly revision: number; // monotonic per-chameleon texture dirty flag
}

export interface PaintToolState {
  readonly activeHex: string;
  readonly secondaryHex: string;
  readonly hue: number; // 0..360
  readonly saturation: number; // 0..1
  readonly value: number; // 0..1
  readonly roughness: number; // 0..0.95
  readonly pattern: PatternStampId;
  readonly brushSize: BrushSizeId;
  readonly targetZone: PaintTargetZone;
  readonly swatchIndex: number;
  readonly lastEyedropperLabel: string;
  readonly cursorU: number; // 0..1 normalized screen reticle X for gamepad paint
  readonly cursorV: number; // 0..1 normalized screen reticle Y for gamepad paint
  readonly focusSection: PaintFocusSection;
}

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface SurfaceSample {
  readonly colorHex: string;
  readonly secondaryHex?: string;
  readonly roughness: number;
  readonly pattern: PatternStampId;
  readonly label: string;
}

export interface AabbBox {
  readonly id: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly colorHex: string;
  readonly secondaryHex?: string;
  readonly roughness: number;
  readonly pattern: PatternStampId;
  readonly surfaceLabel: string;
  readonly climbable?: boolean;
  readonly wallStickable?: boolean;
  readonly solid?: boolean; // default true
}

export type MecchaModelId =
  | "painted-shotgun"
  | "balloon-cluster"
  | "chandelier"
  | "ornate-painting"
  | "grand-piano"
  | "velvet-armchair"
  | "fluted-column"
  | "hay-bale"
  | "studio-cow"
  | "coat-rack";

export interface StagePropPlacement {
  readonly id: string;
  readonly modelId: MecchaModelId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rotY: number;
  readonly scale: number;
  readonly colorHex: string;
  readonly roughness: number;
  readonly surfaceLabel: string;
}

export interface HidingAnchor {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly idealPose: ChameleonPoseId;
  readonly surfaceHex: string;
  readonly secondaryHex?: string;
  readonly surfaceRoughness: number;
  readonly surfacePattern: PatternStampId;
  readonly wallNormal?: Vec3Like; // non-null if wall-stuck anchor
  readonly label: string;
}

export interface StageDefinition {
  readonly id: StageId;
  readonly name: string;
  readonly subtitle: string;
  readonly arenaHalfW: number; // 12
  readonly arenaHalfD: number; // 10
  readonly ceilingY: number; // 5.2
  readonly clearColorHex: string;
  readonly floorHex: string;
  readonly floorSecondaryHex: string;
  readonly floorPattern: PatternStampId;
  readonly floorRoughness: number;
  readonly wallHex: string;
  readonly wallSecondaryHex: string;
  readonly wallPattern: PatternStampId;
  readonly wallRoughness: number;
  readonly ambientHex: string;
  readonly keyLightHex: string;
  readonly accentLightHex: string;
  readonly accentLightPos: Vec3Like;
  readonly hiderSpawn: Vec3Like & { readonly yaw: number };
  readonly seekerSpawn: Vec3Like & { readonly yaw: number };
  readonly titleCameraPos: Vec3Like;
  readonly titleCameraTarget: Vec3Like;
  readonly colliders: readonly AabbBox[];
  readonly props: readonly StagePropPlacement[];
  readonly hidingAnchors: readonly HidingAnchor[];
  readonly patrolWaypoints: readonly Vec3Like[];
}

export interface CamoEvaluation {
  readonly totalPercent: number; // 0..100
  readonly colorMatchPercent: number; // 0..100
  readonly roughnessMatchPercent: number; // 0..100
  readonly patternBonusPercent: number; // 0..100
  readonly poseFitPercent: number; // 0..100
  readonly nearestSurfaceLabel: string;
  readonly nearestSurfaceHex: string;
  readonly buriedRatio: number; // 0..1 (> 0.35 triggers warning)
  readonly isBuriedWarning: boolean;
}

export interface ChameleonActorState {
  readonly id: string;
  readonly displayName: string;
  readonly isPlayer: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly yaw: number;
  readonly pose: ChameleonPoseId;
  readonly grounded: boolean;
  readonly wallStuck: boolean;
  readonly wallNormalX: number;
  readonly wallNormalZ: number;
  readonly paint: ChameleonPaintState;
  readonly camo: CamoEvaluation;
  readonly spotted: boolean;
  readonly popOutTimer: number; // >0 animates spring pop-out wobble
  readonly tauntWaveTimer: number; // >0 renders expanding golden whistle ring
  readonly tauntSurviveTimer: number; // counts down 8s for Daredevil Bonus
  readonly qualityTier?: "sloppy" | "clever" | "master"; // for AI hiders
}

export type SeekerAiBehavior = "patrol" | "suspicious" | "investigate" | "aiming" | "cooldown";

export interface SeekerActorState {
  readonly isPlayer: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly grounded: boolean;
  readonly crouching: boolean;
  readonly zooming: boolean;
  readonly missHearts: number;
  readonly maxMissHearts: number;
  readonly shotCooldown: number;
  readonly recoilTimer: number;
  readonly sonarCooldown: number;
  readonly sonarActiveTimer: number;
  readonly sonarTargetDir: Vec3Like | null;
  readonly aiBehavior: SeekerAiBehavior;
  readonly suspicion: number; // 0..1
  readonly aiWaypointIndex: number;
  readonly aiTargetPos: Vec3Like | null;
  readonly distanceToPlayerHider: number;
}

export interface RainbowTracerState {
  readonly id: number;
  readonly start: Vec3Like;
  readonly end: Vec3Like;
  readonly hitChameleon: boolean;
  readonly age: number;
  readonly maxAge: number;
}

export interface PaintSplatDecalState {
  readonly id: number;
  readonly pos: Vec3Like;
  readonly normal: Vec3Like;
  readonly colorHex: string;
  readonly radius: number;
}

export interface RoundScoreBreakdown {
  readonly role: GameRole;
  readonly stageId: StageId;
  readonly won: boolean;
  readonly baseScore: number;
  readonly camoScore: number;
  readonly nerveOrAccuracyScore: number;
  readonly tauntOrSpeedScore: number;
  readonly totalScore: number;
  readonly rank: RankGrade;
  readonly isNewBest: boolean;
  readonly headline: string;
  readonly detailLine: string;
}

export interface HighScoreRecord {
  readonly bestScoreByStageRole: Record<string, number>; // `${stageId}:${role}` -> best score
  readonly roundsPlayed: number;
  readonly bestCamoPercent: number;
}

export type SimEvent =
  | { readonly type: "ui-move" }
  | { readonly type: "ui-confirm" }
  | { readonly type: "ui-back" }
  | { readonly type: "phase-changed"; readonly mode: GameMode }
  | {
      readonly type: "eyedropper-sample";
      readonly colorHex: string;
      readonly roughness: number;
      readonly label: string;
    }
  | { readonly type: "paint-stroke"; readonly zone: PaintTargetZone; readonly colorHex: string }
  | {
      readonly type: "paint-fill";
      readonly zone: PaintTargetZone;
      readonly pattern: PatternStampId;
      readonly colorHex: string;
    }
  | { readonly type: "pose-changed"; readonly pose: ChameleonPoseId }
  | { readonly type: "wall-stick"; readonly stuck: boolean }
  | {
      readonly type: "whistle-taunt";
      readonly x: number;
      readonly y: number;
      readonly z: number;
      readonly fromPlayer: boolean;
    }
  | { readonly type: "taunt-survived"; readonly bonus: number }
  | { readonly type: "close-call"; readonly bonus: number }
  | { readonly type: "shotgun-fired"; readonly tracer: RainbowTracerState }
  | {
      readonly type: "shot-miss";
      readonly splat: PaintSplatDecalState;
      readonly remainingHearts: number;
    }
  | {
      readonly type: "chameleon-spotted";
      readonly chameleonId: string;
      readonly x: number;
      readonly y: number;
      readonly z: number;
    }
  | { readonly type: "sonar-ping"; readonly hasTarget: boolean }
  | { readonly type: "buried-warning" }
  | { readonly type: "round-reveal"; readonly breakdown: RoundScoreBreakdown };

export interface MecchaSnapshot {
  readonly mode: GameMode;
  readonly role: GameRole;
  readonly stageId: StageId;
  readonly activeOverlay: ActiveOverlay;
  readonly phaseTimeRemaining: number;
  readonly phaseDuration: number;
  readonly worldRevision: number;
  readonly frozen: boolean;
  readonly paused: boolean;
  readonly pausedFromMode?: Exclude<GameMode, "paused">;
  readonly titleFocusIndex: number;
  readonly pauseFocusIndex: number;
  readonly revealFocusIndex: number;
  readonly poseFocusIndex: number;
  readonly paintTool: PaintToolState;
  readonly hiders: readonly ChameleonActorState[];
  readonly playerHider: ChameleonActorState | null;
  readonly seeker: SeekerActorState;
  readonly remainingHiders: number;
  readonly totalHiders: number;
  readonly orbitYaw: number;
  readonly orbitPitch: number;
  readonly orbitDistance: number;
  readonly cameraFov: number;
  readonly heartbeatIntensity: number; // 0..1
  readonly toastText: string | null;
  readonly tracers: readonly RainbowTracerState[];
  readonly splats: readonly PaintSplatDecalState[];
  readonly revealBreakdown: RoundScoreBreakdown | null;
  readonly highScores: HighScoreRecord;
}

export interface HudActions {
  onSelectRole(role: GameRole): void;
  onSelectStage(stageId: StageId): void;
  onStartRound(): void;
  onResume(): void;
  onRestartRound(): void;
  onSwapRoleAndStart(): void;
  onNextStageAndStart(): void;
  onReturnToTitle(): void;
  onReturnToLauncher(): void;
  onTogglePaintOverlay(): void;
  onTogglePoseOverlay(): void;
  onSelectPose(pose: ChameleonPoseId): void;
  onToggleWallStick(): void;
  onLockHideEarly(): void;
  onTriggerTaunt(): void;
  onSelectSwatch(index: number): void;
  onSetHsv(h: number, s: number, v: number): void;
  onSetRoughness(roughness: number): void;
  onSelectPattern(pattern: PatternStampId): void;
  onSelectBrushSize(size: BrushSizeId): void;
  onSelectTargetZone(zone: PaintTargetZone): void;
  onFillBodyOrZone(): void;
  onTriggerEyedropper(): void;
  onUndoPaint(): void;
  onResetPaintWhite(): void;
}
