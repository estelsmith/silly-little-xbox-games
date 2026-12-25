export type TeardownModelId =
  | "sledgehammer"
  | "shotgun"
  | "blowtorch"
  | "spray-can"
  | "pipe-bomb"
  | "extinguisher"
  | "dump-truck"
  | "sports-car"
  | "escape-van"
  | "propane-tank"
  | "heist-target"
  | "alarm-box";

export type MissionId = "lee-chemicals" | "west-point-marina" | "villa-gordon";

export type ToolId =
  | "sledgehammer"
  | "spray-can"
  | "shotgun"
  | "blowtorch"
  | "plank-gun"
  | "pipe-bomb"
  | "extinguisher";

export type GameMode = "title" | "playing" | "victory" | "failed";
export type HeistPhase = "planning" | "alarm" | "sandbox";
export type ActiveOverlay = "none" | "title" | "map" | "pause" | "victory" | "failed";
export type InputMode = "keyboard-mouse" | "xbox";

export const VoxelMaterial = {
  Air: 0,
  Ground: 1,
  Water: 2,
  Glass: 3,
  Wood: 4,
  Brick: 5,
  Concrete: 6,
  Steel: 7,
  Foliage: 8,
  Trim: 9,
} as const;

export type VoxelMaterial = (typeof VoxelMaterial)[keyof typeof VoxelMaterial];

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface GridCoord {
  readonly gx: number;
  readonly gy: number;
  readonly gz: number;
}

export interface VoxelRaycastHit {
  readonly hit: boolean;
  readonly point: Vec3;
  readonly normal: Vec3;
  readonly gx: number;
  readonly gy: number;
  readonly gz: number;
  readonly material: VoxelMaterial;
  readonly distance: number;
}

export interface CarveSphereResult {
  readonly brokenCount: number;
  readonly dominantMaterial: VoxelMaterial;
  readonly dominantRgb: readonly [number, number, number];
  readonly brokenPositions: readonly Vec3[];
}

export interface VoxelWorldSnapshot {
  readonly materials: Uint8Array;
  readonly paletteIds: Uint8Array;
}

export interface ToolDef {
  readonly id: ToolId;
  readonly slot: number; // 0..6
  readonly label: string;
  readonly shortLabel: string;
  readonly maxAmmo: number | null; // null = infinite
  readonly accentHex: string;
}

interface MissionPalette {
  readonly skyRgba: readonly [number, number, number, number];
  readonly fogRgb: readonly [number, number, number];
  readonly fogDensity: number;
  readonly sunDir: Vec3;
  readonly sunColor: readonly [number, number, number];
  readonly sunIntensity: number;
  readonly hemiSky: readonly [number, number, number];
  readonly hemiGround: readonly [number, number, number];
  readonly hemiIntensity: number;
  readonly waterColor: readonly [number, number, number];
  readonly hasWaterPlane: boolean;
  readonly waterLevelY: number;
}

export interface MissionDef {
  readonly id: MissionId;
  readonly index: number;
  readonly title: string;
  readonly subtitle: string;
  readonly briefing: string;
  readonly requiredCount: number;
  readonly optionalCount: number;
  readonly spawnPos: Vec3;
  readonly spawnYaw: number;
  readonly spawnPitch: number;
  readonly escapeZonePos: Vec3;
  readonly escapeZoneYaw: number;
  readonly escapeZoneRadius: number;
  readonly palette: MissionPalette;
}

export interface HeistTargetState {
  readonly id: string;
  readonly label: string;
  readonly required: boolean;
  readonly alarmWired: boolean;
  readonly pos: Vec3;
  readonly alarmBoxPos: Vec3 | null;
  readonly alarmSupportVoxel: Vec3 | null;
  collected: boolean;
  alarmTripped: boolean;
}

export type VehicleKind = "dump-truck" | "sports-car";

export interface VehicleState {
  readonly id: string;
  readonly kind: VehicleKind;
  readonly label: string;
  readonly halfWidth: number;
  readonly halfLength: number;
  readonly height: number;
  readonly maxSpeed: number;
  readonly maxReverse: number;
  readonly accel: number;
  readonly ramHardness: number; // 3 (Brick/Trim) for dump-truck, 2 (Wood) for sports-car
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  steerAngle: number;
  wheelSpin: number;
  occupant: boolean;
}

export interface PropaneTankState {
  readonly id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  carried: boolean;
  exploded: boolean;
  fuseTimer: number; // >0 when ignited by blowtorch/fire
}

export interface PlacedPlank {
  readonly id: number;
  readonly start: Vec3;
  readonly end: Vec3;
  readonly width: number;
  readonly thickness: number;
  readonly length: number;
}

export interface SprayMark {
  readonly id: number;
  readonly pos: Vec3;
  readonly normal: Vec3;
  readonly yaw: number;
  readonly isArrow: boolean;
}

export interface ThrownBomb {
  readonly id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuseRemaining: number;
  exploded: boolean;
}

export interface FireCell {
  readonly gx: number;
  readonly gy: number;
  readonly gz: number;
  life: number;
}

export interface ActivePrompt {
  readonly kind: "target" | "vehicle" | "escape" | "propane" | "plank-anchor";
  readonly label: string;
  readonly actionKey: "interact" | "alt" | "fire";
  readonly targetId?: string;
}

type StaticDecorKind =
  "pylon" | "lamppost" | "pine-tree" | "olive-tree" | "yard-stripe" | "bollard" | "dock-post";

export interface StaticDecorItem {
  readonly kind: StaticDecorKind;
  readonly pos: Vec3;
  readonly yaw: number;
  readonly scale: number;
  readonly width?: number;
  readonly length?: number;
}

export interface BuildingFootprint {
  readonly label: string;
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
  readonly colorHex: string;
}

export interface BuiltMissionLayout {
  readonly targets: HeistTargetState[];
  readonly vehicles: VehicleState[];
  readonly propaneTanks: PropaneTankState[];
  readonly staticDecor: readonly StaticDecorItem[];
  readonly buildingFootprints: readonly BuildingFootprint[];
}

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  grounded: boolean;
  coyoteTimer: number;
  crouching: boolean;
  sprintFactor: number;
  bobPhase: number;
  inWater: boolean;
  swingTimer: number;
  recoilTimer: number;
  carriedPropaneId: string | null;
}

export interface MissionProgressRecord {
  readonly completed: boolean;
  readonly bestStars: number; // 0..3
  readonly bestTimeRemaining: number;
  readonly bestScore: number;
}

export interface TeardownSaveData {
  readonly version: 1;
  readonly missions: Readonly<Record<MissionId, MissionProgressRecord>>;
  readonly totalDemolishedVoxels: number;
  readonly relaxedTimer: boolean;
}

export type SimEvent =
  | {
      readonly type: "voxel-break";
      readonly pos: Vec3;
      readonly material: VoxelMaterial;
      readonly count: number;
      readonly rgb: readonly [number, number, number];
    }
  | {
      readonly type: "explosion";
      readonly pos: Vec3;
      readonly radius: number;
      readonly strength: number;
    }
  | { readonly type: "tool-use"; readonly tool: ToolId; readonly pos: Vec3 }
  | { readonly type: "plank-placed"; readonly plank: PlacedPlank }
  | { readonly type: "spray-painted"; readonly mark: SprayMark }
  | {
      readonly type: "target-collected";
      readonly targetId: string;
      readonly label: string;
      readonly required: boolean;
      readonly remainingRequired: number;
    }
  | { readonly type: "alarm-triggered"; readonly reason: string }
  | { readonly type: "vehicle-ram"; readonly pos: Vec3; readonly intensity: number }
  | { readonly type: "vehicle-enter"; readonly vehicleId: string }
  | { readonly type: "vehicle-exit"; readonly vehicleId: string }
  | { readonly type: "fire-extinguished"; readonly pos: Vec3 }
  | {
      readonly type: "mission-victory";
      readonly stars: number;
      readonly score: number;
      readonly timeRemaining: number;
    }
  | { readonly type: "mission-failed"; readonly reason: string };

export interface FrameInput {
  readonly moveX: number;
  readonly moveY: number;
  readonly lookDeltaYaw: number;
  readonly lookDeltaPitch: number;
  readonly fireHeld: boolean;
  readonly fireJustPressed: boolean;
  readonly altHeld: boolean;
  readonly altJustPressed: boolean;
  readonly jumpJustPressed: boolean;
  readonly jumpHeld: boolean;
  readonly crouchJustPressed: boolean;
  readonly interactJustPressed: boolean;
  readonly cycleToolDelta: number; // -1, 0, +1
  readonly directToolSlot: number | null; // 0..6
}

export interface EndSummary {
  readonly victory: boolean;
  readonly reason: string;
  readonly stars: number;
  readonly score: number;
  readonly timeRemaining: number;
  readonly requiredCollected: number;
  readonly requiredTotal: number;
  readonly optionalCollected: number;
  readonly optionalTotal: number;
  readonly demolishedVoxels: number;
}

export interface HudSnapshot {
  readonly mode: GameMode;
  readonly phase: HeistPhase;
  readonly overlay: ActiveOverlay;
  readonly mission: MissionDef;
  readonly missionId: MissionId;
  readonly sandbox: boolean;
  readonly relaxedTimer: boolean;
  readonly requiredCollected: number;
  readonly requiredTotal: number;
  readonly optionalCollected: number;
  readonly optionalTotal: number;
  readonly alarmTimeRemaining: number;
  readonly alarmDuration: number;
  readonly canEscape: boolean;
  readonly hasPrepSnapshot: boolean;
  readonly selectedTool: ToolId;
  readonly selectedToolSlot: number;
  readonly toolAmmo: Readonly<Record<ToolId, number | null>>;
  readonly plankAnchorActive: boolean;
  readonly carryingPropane: boolean;
  readonly activeVehicle: {
    readonly id: string;
    readonly label: string;
    readonly speedKmh: number;
  } | null;
  readonly prompt: ActivePrompt | null;
  readonly toastText: string | null;
  readonly demolishedVoxels: number;
  readonly endSummary: EndSummary | null;
  readonly progress: Readonly<Record<MissionId, MissionProgressRecord>>;
  readonly inputMode: InputMode;
  readonly pointerLocked: boolean;
}

export interface SimDebugSummary {
  readonly mode: GameMode;
  readonly phase: HeistPhase;
  readonly missionId: MissionId;
  readonly sandbox: boolean;
  readonly relaxedTimer: boolean;
  readonly worldRevision: number;
  readonly selectedTool: ToolId;
  readonly selectedToolSlot: number;
  readonly requiredCollected: number;
  readonly requiredTotal: number;
  readonly optionalCollected: number;
  readonly optionalTotal: number;
  readonly alarmTimeRemaining: number;
  readonly hasPrepSnapshot: boolean;
  readonly plankCount: number;
  readonly sprayCount: number;
  readonly demolishedVoxels: number;
  readonly activeVehicleId: string | null;
  readonly playerPos: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly yaw: number;
    readonly pitch: number;
  };
}
