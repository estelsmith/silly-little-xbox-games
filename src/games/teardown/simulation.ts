import {
  ALARM_DURATION_RELAXED,
  ALARM_DURATION_STANDARD,
  GRID_X,
  GRID_Y,
  GRID_Z,
  MAX_PLACED_PLANKS,
  MAX_SPRAY_MARKS,
  PLAYER_CROUCH_HEIGHT,
  PLAYER_EYE_CROUCH,
  PLAYER_EYE_STAND,
  PLAYER_RADIUS,
  PLAYER_STAND_HEIGHT,
  PLAYER_STEP_HEIGHT,
  TOOL_BY_ID,
  TOOLS,
  VOXEL_SIZE,
  WORLD_SIZE_X,
  WORLD_SIZE_Z,
} from "./constants.ts";
import { buildMissionWorld, getMissionDef } from "./levels.ts";
import {
  VoxelMaterial,
  type ActiveOverlay,
  type ActivePrompt,
  type BuildingFootprint,
  type EndSummary,
  type FireCell,
  type FrameInput,
  type GameMode,
  type HeistPhase,
  type HeistTargetState,
  type HudSnapshot,
  type InputMode,
  type MissionDef,
  type MissionId,
  type MissionProgressRecord,
  type PlacedPlank,
  type PlayerState,
  type PropaneTankState,
  type SimDebugSummary,
  type SimEvent,
  type SprayMark,
  type StaticDecorItem,
  type ThrownBomb,
  type ToolId,
  type Vec3,
  type VehicleState,
  type VoxelRaycastHit,
  type VoxelWorldSnapshot,
} from "./types.ts";
import { getMaterialHardness, VoxelWorld } from "./voxelWorld.ts";

const GRAVITY = 20.0;
const JUMP_SPEED = 7.4;
const WATER_JUMP_SPEED = 5.8;
const WALK_SPEED = 7.4;
const SPRINT_SPEED = 9.4;
const CROUCH_SPEED = 4.4;
const WATER_SPEED = 4.2;
const COYOTE_TIME = 0.12;
const MAX_PITCH = 1.44;
const MAX_FIRE_CELLS = 48;
const MAX_THROWN_BOMBS = 16;
const PLANK_WIDTH = 0.95;
const PLANK_THICKNESS = 0.16;
const PLANK_MIN_LEN = 0.6;
const PLANK_MAX_LEN = 6.5;
const PLANK_AIM_RANGE = 10.0;

export const EMPTY_FRAME_INPUT: FrameInput = Object.freeze({
  moveX: 0,
  moveY: 0,
  lookDeltaYaw: 0,
  lookDeltaPitch: 0,
  fireHeld: false,
  fireJustPressed: false,
  altHeld: false,
  altJustPressed: false,
  jumpJustPressed: false,
  jumpHeld: false,
  crouchJustPressed: false,
  interactJustPressed: false,
  cycleToolDelta: 0,
  directToolSlot: null,
});

export function getLookDirection(yaw: number, pitch: number): Vec3 {
  const cosPitch = Math.cos(pitch);
  return {
    x: Math.sin(yaw) * cosPitch,
    y: -Math.sin(pitch),
    z: Math.cos(yaw) * cosPitch,
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function finiteOrZero(v: number): number {
  return Number.isFinite(v) ? v : 0;
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

interface PrepSnapshot {
  readonly world: VoxelWorldSnapshot;
  readonly planks: readonly PlacedPlank[];
  readonly sprayMarks: readonly SprayMark[];
  readonly targets: readonly HeistTargetState[];
  readonly vehicles: readonly VehicleState[];
  readonly propaneTanks: readonly PropaneTankState[];
  readonly toolAmmo: Record<ToolId, number | null>;
  readonly player: PlayerState;
  readonly activeVehicleId: string | null;
  readonly selectedTool: ToolId;
  readonly demolishedVoxels: number;
  readonly nextEntityId: number;
}

export interface LoadMissionOptions {
  readonly sandbox?: boolean;
  readonly startPlaying?: boolean;
  readonly relaxedTimer?: boolean;
}

function createInitialAmmo(): Record<ToolId, number | null> {
  return {
    sledgehammer: TOOL_BY_ID.sledgehammer.maxAmmo,
    "spray-can": TOOL_BY_ID["spray-can"].maxAmmo,
    shotgun: TOOL_BY_ID.shotgun.maxAmmo,
    blowtorch: TOOL_BY_ID.blowtorch.maxAmmo,
    "plank-gun": TOOL_BY_ID["plank-gun"].maxAmmo,
    "pipe-bomb": TOOL_BY_ID["pipe-bomb"].maxAmmo,
    extinguisher: TOOL_BY_ID.extinguisher.maxAmmo,
  };
}

export class TeardownSimulation {
  readonly world = new VoxelWorld();
  worldRevision = 0;

  mode: GameMode = "title";
  phase: HeistPhase = "planning";
  missionId: MissionId = "lee-chemicals";
  mission: MissionDef = getMissionDef("lee-chemicals");
  sandbox = false;
  relaxedTimer = false;

  readonly player: PlayerState = {
    x: 27,
    y: VOXEL_SIZE,
    z: 41,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: Math.PI,
    pitch: 0,
    grounded: true,
    coyoteTimer: 0,
    crouching: false,
    sprintFactor: 0,
    bobPhase: 0,
    inWater: false,
    swingTimer: 0,
    recoilTimer: 0,
    carriedPropaneId: null,
  };

  selectedTool: ToolId = "sledgehammer";
  toolAmmo: Record<ToolId, number | null> = createInitialAmmo();

  plankAnchor: Vec3 | null = null;
  plankPreviewEnd: Vec3 | null = null;
  plankPreviewValid = false;

  planks: PlacedPlank[] = [];
  sprayMarks: SprayMark[] = [];
  bombs: ThrownBomb[] = [];
  fires: FireCell[] = [];
  targets: HeistTargetState[] = [];
  vehicles: VehicleState[] = [];
  propaneTanks: PropaneTankState[] = [];
  staticDecor: readonly StaticDecorItem[] = [];
  buildingFootprints: readonly BuildingFootprint[] = [];

  toastText: string | null = null;
  toastTimer = 0;
  elapsedTime = 0;
  alarmDuration: number = ALARM_DURATION_STANDARD;
  alarmTimeRemaining: number = ALARM_DURATION_STANDARD;
  demolishedVoxels = 0;
  searchlightAngle = 0;

  blowtorchActive = false;
  extinguisherActive = false;
  sprayActive = false;
  activeVehicleId: string | null = null;
  endSummary: EndSummary | null = null;

  private prepSnapshot: PrepSnapshot | null = null;
  private events: SimEvent[] = [];
  private toolCooldown = 0;
  private sprayCooldown = 0;
  private torchTickAccum = 0;
  private foamTickAccum = 0;
  private fireTickAccum = 0;
  private nextEntityId = 1;
  private rngState = 0x5f3759df;

  constructor(initialMission: MissionId = "lee-chemicals", startInTitle = true) {
    this.loadMission(initialMission, { startPlaying: !startInTitle });
  }

  get hasPrepSnapshot(): boolean {
    return this.prepSnapshot !== null;
  }

  get activeVehicle(): VehicleState | null {
    if (!this.activeVehicleId) {
      return null;
    }
    return this.vehicles.find((v) => v.id === this.activeVehicleId) ?? null;
  }

  private nextRand(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) | 0;
    return (this.rngState >>> 0) / 4294967296;
  }

  private showToast(text: string, duration = 2.6): void {
    this.toastText = text;
    this.toastTimer = duration;
  }

  clearToast(): void {
    this.toastText = null;
    this.toastTimer = 0;
  }

  setRelaxedTimer(relaxed: boolean): void {
    this.relaxedTimer = relaxed;
    this.alarmDuration = relaxed ? ALARM_DURATION_RELAXED : ALARM_DURATION_STANDARD;
    if (this.phase !== "alarm") {
      this.alarmTimeRemaining = this.alarmDuration;
    }
  }

  setSandbox(sandbox: boolean): void {
    this.sandbox = sandbox;
    if (this.mode === "playing" && this.phase !== "alarm") {
      this.phase = sandbox ? "sandbox" : "planning";
    }
  }

  loadMission(missionId: MissionId, options?: LoadMissionOptions): void {
    this.missionId = missionId;
    this.mission = getMissionDef(missionId);
    if (options?.sandbox !== undefined) {
      this.sandbox = options.sandbox;
    }
    if (options?.relaxedTimer !== undefined) {
      this.relaxedTimer = options.relaxedTimer;
    }

    this.alarmDuration = this.relaxedTimer ? ALARM_DURATION_RELAXED : ALARM_DURATION_STANDARD;
    this.alarmTimeRemaining = this.alarmDuration;
    this.mode = options?.startPlaying ? "playing" : "title";
    this.phase = this.sandbox ? "sandbox" : "planning";

    const layout = buildMissionWorld(missionId, this.world);
    this.targets = layout.targets;
    this.vehicles = layout.vehicles;
    this.propaneTanks = layout.propaneTanks;
    this.staticDecor = layout.staticDecor;
    this.buildingFootprints = layout.buildingFootprints;

    this.planks = [];
    this.sprayMarks = [];
    this.bombs = [];
    this.fires = [];
    this.plankAnchor = null;
    this.plankPreviewEnd = null;
    this.plankPreviewValid = false;
    this.selectedTool = "sledgehammer";
    this.toolAmmo = createInitialAmmo();
    this.activeVehicleId = null;
    this.endSummary = null;
    this.prepSnapshot = null;
    this.events = [];
    this.demolishedVoxels = 0;
    this.elapsedTime = 0;
    this.searchlightAngle = 0;
    this.toolCooldown = 0;
    this.sprayCooldown = 0;
    this.torchTickAccum = 0;
    this.foamTickAccum = 0;
    this.fireTickAccum = 0;
    this.blowtorchActive = false;
    this.extinguisherActive = false;
    this.sprayActive = false;
    this.nextEntityId = 1;
    this.rngState = 0x5f3759df ^ (this.mission.index * 2654435761);

    this.resetPlayerToSpawn();
    this.clearToast();
    this.worldRevision += 1;
  }

  restartMission(): void {
    this.loadMission(this.missionId, {
      sandbox: this.sandbox,
      startPlaying: true,
      relaxedTimer: this.relaxedTimer,
    });
    this.showToast(`MISSION RESET — ${this.mission.title.toUpperCase()}`);
  }

  private resetPlayerToSpawn(): void {
    this.player.x = this.mission.spawnPos.x;
    this.player.y = this.mission.spawnPos.y;
    this.player.z = this.mission.spawnPos.z;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.player.yaw = this.mission.spawnYaw;
    this.player.pitch = this.mission.spawnPitch;
    this.player.grounded = true;
    this.player.coyoteTimer = 0;
    this.player.crouching = false;
    this.player.sprintFactor = 0;
    this.player.bobPhase = 0;
    this.player.inWater = false;
    this.player.swingTimer = 0;
    this.player.recoilTimer = 0;
    this.player.carriedPropaneId = null;
  }

  capturePrepSnapshot(): void {
    this.prepSnapshot = {
      world: this.world.cloneSnapshot(),
      planks: this.planks.map((p) => ({
        ...p,
        start: { ...p.start },
        end: { ...p.end },
      })),
      sprayMarks: this.sprayMarks.map((s) => ({
        ...s,
        pos: { ...s.pos },
        normal: { ...s.normal },
      })),
      targets: this.targets.map((t) => ({
        ...t,
        pos: { ...t.pos },
        alarmBoxPos: t.alarmBoxPos ? { ...t.alarmBoxPos } : null,
        alarmSupportVoxel: t.alarmSupportVoxel ? { ...t.alarmSupportVoxel } : null,
      })),
      vehicles: this.vehicles.map((v) => ({
        ...v,
        occupant: v.id === this.activeVehicleId,
        speed: 0,
        steerAngle: 0,
      })),
      propaneTanks: this.propaneTanks.map((p) => ({ ...p, carried: false })),
      toolAmmo: { ...this.toolAmmo },
      player: { ...this.player, vx: 0, vy: 0, vz: 0, carriedPropaneId: null },
      activeVehicleId: this.activeVehicleId,
      selectedTool: this.selectedTool,
      demolishedVoxels: this.demolishedVoxels,
      nextEntityId: this.nextEntityId,
    };
    this.showToast("PRE-ALARM PREP SNAPSHOT SAVED");
  }

  retryFromPrep(): boolean {
    if (!this.prepSnapshot) {
      return false;
    }
    const snap = this.prepSnapshot;
    this.world.restoreSnapshot(snap.world);
    this.planks = snap.planks.map((p) => ({
      ...p,
      start: { ...p.start },
      end: { ...p.end },
    }));
    this.sprayMarks = snap.sprayMarks.map((s) => ({
      ...s,
      pos: { ...s.pos },
      normal: { ...s.normal },
    }));
    this.targets = snap.targets.map((t) => ({
      ...t,
      pos: { ...t.pos },
      alarmBoxPos: t.alarmBoxPos ? { ...t.alarmBoxPos } : null,
      alarmSupportVoxel: t.alarmSupportVoxel ? { ...t.alarmSupportVoxel } : null,
    }));
    this.vehicles = snap.vehicles.map((v) => ({ ...v }));
    this.propaneTanks = snap.propaneTanks.map((p) => ({ ...p }));
    this.toolAmmo = { ...snap.toolAmmo };
    Object.assign(this.player, snap.player);
    this.activeVehicleId = snap.activeVehicleId;
    this.selectedTool = snap.selectedTool;
    this.demolishedVoxels = snap.demolishedVoxels;
    this.nextEntityId = snap.nextEntityId;

    this.bombs = [];
    this.fires = [];
    this.events = [];
    this.plankAnchor = null;
    this.plankPreviewEnd = null;
    this.plankPreviewValid = false;
    this.endSummary = null;
    this.mode = "playing";
    this.phase = this.sandbox ? "sandbox" : "planning";
    this.alarmDuration = this.relaxedTimer ? ALARM_DURATION_RELAXED : ALARM_DURATION_STANDARD;
    this.alarmTimeRemaining = this.alarmDuration;
    this.searchlightAngle = 0;
    this.toolCooldown = 0;
    this.sprayCooldown = 0;
    this.torchTickAccum = 0;
    this.foamTickAccum = 0;
    this.fireTickAccum = 0;
    this.blowtorchActive = false;
    this.extinguisherActive = false;
    this.sprayActive = false;
    this.worldRevision += 1;
    this.showToast("RESTORED PRE-ALARM PREP");
    return true;
  }

  getPlayerEyePos(): Vec3 {
    const vehicle = this.activeVehicle;
    if (vehicle) {
      return {
        x: vehicle.x,
        y: vehicle.y + vehicle.height * 0.78,
        z: vehicle.z,
      };
    }
    return {
      x: this.player.x,
      y: this.player.y + (this.player.crouching ? PLAYER_EYE_CROUCH : PLAYER_EYE_STAND),
      z: this.player.z,
    };
  }

  getAimHit(maxDist = 18): VoxelRaycastHit {
    return this.world.raycast(
      this.getPlayerEyePos(),
      getLookDirection(this.player.yaw, this.player.pitch),
      maxDist,
    );
  }

  selectTool(toolId: ToolId): void {
    if (this.selectedTool === toolId) {
      return;
    }
    this.selectedTool = toolId;
    this.toolCooldown = 0;
    this.plankAnchor = null;
    this.plankPreviewEnd = null;
    this.plankPreviewValid = false;
    this.blowtorchActive = false;
    this.extinguisherActive = false;
    this.sprayActive = false;
  }

  selectToolSlot(slot: number): void {
    if (!Number.isFinite(slot)) {
      return;
    }
    const normalized = ((Math.trunc(slot) % TOOLS.length) + TOOLS.length) % TOOLS.length;
    const def = TOOLS[normalized];
    if (def) {
      this.selectTool(def.id);
    }
  }

  setPose(x: number, y: number, z: number, yaw: number, pitch: number): void {
    if (Number.isFinite(x)) {
      this.player.x = clamp(x, VOXEL_SIZE * 1.5, WORLD_SIZE_X - VOXEL_SIZE * 1.5);
    }
    if (Number.isFinite(y)) {
      this.player.y = clamp(y, VOXEL_SIZE * 0.5, GRID_Y * VOXEL_SIZE - 1);
    }
    if (Number.isFinite(z)) {
      this.player.z = clamp(z, VOXEL_SIZE * 1.5, WORLD_SIZE_Z - VOXEL_SIZE * 1.5);
    }
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    if (Number.isFinite(yaw)) {
      this.player.yaw = yaw;
    }
    if (Number.isFinite(pitch)) {
      this.player.pitch = clamp(pitch, -MAX_PITCH, MAX_PITCH);
    }
  }

  drainEvents(): SimEvent[] {
    if (this.events.length === 0) {
      return [];
    }
    const drained = this.events;
    this.events = [];
    return drained;
  }

  setAlarmTime(seconds: number): void {
    if (!Number.isFinite(seconds)) {
      return;
    }
    this.alarmTimeRemaining = Math.max(0, seconds);
  }

  triggerAlarm(reason = "SECURITY ALARM TRIPPED!"): boolean {
    if (this.sandbox || this.phase === "alarm" || this.mode !== "playing") {
      return false;
    }
    if (!this.prepSnapshot) {
      this.capturePrepSnapshot();
    }
    this.phase = "alarm";
    this.alarmDuration = this.relaxedTimer ? ALARM_DURATION_RELAXED : ALARM_DURATION_STANDARD;
    this.alarmTimeRemaining = this.alarmDuration;
    this.events.push({ type: "alarm-triggered", reason });
    this.showToast(`ALARM! ${String(this.alarmDuration)}s TO ESCAPE!`, 3.5);
    return true;
  }

  collectTarget(targetIdOrIndex: string | number): boolean {
    let target: HeistTargetState | undefined;
    if (typeof targetIdOrIndex === "number") {
      target = this.targets[targetIdOrIndex];
    } else {
      target = this.targets.find((t) => t.id === targetIdOrIndex);
    }
    if (!target || target.collected) {
      return false;
    }

    if (target.alarmWired && !this.sandbox && this.phase === "planning") {
      // Capture prep snapshot BEFORE marking target collected so Retry From Prep restores it intact!
      if (!this.prepSnapshot) {
        this.capturePrepSnapshot();
      }
      target.alarmTripped = true;
      this.phase = "alarm";
      this.alarmDuration = this.relaxedTimer ? ALARM_DURATION_RELAXED : ALARM_DURATION_STANDARD;
      this.alarmTimeRemaining = this.alarmDuration;
      this.events.push({
        type: "alarm-triggered",
        reason: `${target.label} alarm circuit broken!`,
      });
    }

    target.collected = true;
    const remainingRequired = this.getRemainingRequiredCount();
    this.events.push({
      type: "target-collected",
      targetId: target.id,
      label: target.label,
      required: target.required,
      remainingRequired,
    });

    if (remainingRequired === 0) {
      this.showToast("ALL REQUIRED TARGETS SECURED — HEAD TO ESCAPE VAN!", 3.5);
    } else {
      this.showToast(
        `${target.label.toUpperCase()} STOLEN (${String(remainingRequired)} REQUIRED LEFT)`,
        2.8,
      );
    }
    return true;
  }

  completeMission(): boolean {
    if (this.mode !== "playing") {
      return false;
    }
    const { requiredCollected, requiredTotal, optionalCollected, optionalTotal } =
      this.getTargetCounts();
    const allOptional = optionalCollected >= optionalTotal;
    const fastEscape = this.sandbox || this.alarmTimeRemaining >= 15;
    const stars = 1 + (allOptional ? 1 : 0) + (fastEscape ? 1 : 0);
    const timeRemaining = Math.round(this.alarmTimeRemaining * 10) / 10;
    const score =
      requiredCollected * 1000 +
      optionalCollected * 500 +
      Math.round(timeRemaining * 25) +
      Math.min(2000, this.demolishedVoxels * 2);

    this.mode = "victory";
    this.blowtorchActive = false;
    this.extinguisherActive = false;
    this.sprayActive = false;
    this.endSummary = {
      victory: true,
      reason: this.sandbox ? "SANDBOX COMPLETE — FREE PLAY" : "ESCAPED CLEANLY!",
      stars,
      score,
      timeRemaining,
      requiredCollected,
      requiredTotal,
      optionalCollected,
      optionalTotal,
      demolishedVoxels: this.demolishedVoxels,
    };
    this.events.push({
      type: "mission-victory",
      stars,
      score,
      timeRemaining,
    });
    return true;
  }

  triggerFail(reason = "SECURITY ARRIVED — TIME EXPIRED!"): void {
    if (this.mode !== "playing") {
      return;
    }
    const { requiredCollected, requiredTotal, optionalCollected, optionalTotal } =
      this.getTargetCounts();
    this.mode = "failed";
    this.blowtorchActive = false;
    this.extinguisherActive = false;
    this.sprayActive = false;
    this.endSummary = {
      victory: false,
      reason,
      stars: 0,
      score: 0,
      timeRemaining: 0,
      requiredCollected,
      requiredTotal,
      optionalCollected,
      optionalTotal,
      demolishedVoxels: this.demolishedVoxels,
    };
    this.events.push({ type: "mission-failed", reason });
  }

  enterVehicle(vehicleId?: string): boolean {
    if (this.activeVehicleId) {
      return false;
    }
    let vehicle: VehicleState | undefined;
    if (vehicleId) {
      vehicle = this.vehicles.find((v) => v.id === vehicleId);
    } else {
      let bestDist = Number.POSITIVE_INFINITY;
      for (const candidate of this.vehicles) {
        const d = Math.hypot(candidate.x - this.player.x, candidate.z - this.player.z);
        if (d < bestDist) {
          bestDist = d;
          vehicle = candidate;
        }
      }
    }
    if (!vehicle) {
      return false;
    }
    this.dropCarriedPropane();
    this.activeVehicleId = vehicle.id;
    vehicle.occupant = true;
    this.plankAnchor = null;
    this.plankPreviewEnd = null;
    this.plankPreviewValid = false;
    this.blowtorchActive = false;
    this.extinguisherActive = false;
    this.sprayActive = false;
    this.player.x = vehicle.x;
    this.player.y = vehicle.y + 0.5;
    this.player.z = vehicle.z;
    this.player.yaw = vehicle.yaw;
    this.events.push({ type: "vehicle-enter", vehicleId: vehicle.id });
    this.showToast(`DRIVING ${vehicle.label.toUpperCase()}`, 2.0);
    return true;
  }

  exitVehicle(): boolean {
    const vehicle = this.activeVehicle;
    if (!vehicle) {
      return false;
    }
    const rightX = Math.cos(vehicle.yaw);
    const rightZ = -Math.sin(vehicle.yaw);
    const fwdX = Math.sin(vehicle.yaw);
    const fwdZ = Math.cos(vehicle.yaw);
    const sideDist = vehicle.halfWidth + 0.9;
    const endDist = vehicle.halfLength + 1.0;

    const sideCandidates: readonly Vec3[] = [
      { x: vehicle.x - rightX * sideDist, y: vehicle.y, z: vehicle.z - rightZ * sideDist },
      { x: vehicle.x + rightX * sideDist, y: vehicle.y, z: vehicle.z + rightZ * sideDist },
      { x: vehicle.x - fwdX * endDist, y: vehicle.y, z: vehicle.z - fwdZ * endDist },
      { x: vehicle.x + fwdX * endDist, y: vehicle.y, z: vehicle.z + fwdZ * endDist },
    ];

    let chosenCrouch = false;

    const tryCandidates = (height: number, allowWater: boolean): Vec3 | null => {
      for (const candidate of sideCandidates) {
        const clampedX = clamp(candidate.x, VOXEL_SIZE * 1.5, WORLD_SIZE_X - VOXEL_SIZE * 1.5);
        const clampedZ = clamp(candidate.z, VOXEL_SIZE * 1.5, WORLD_SIZE_Z - VOXEL_SIZE * 1.5);
        if (!allowWater) {
          const g = this.world.worldToGrid(clampedX, 0.2, clampedZ);
          if (this.world.getMaterial(g.gx, 0, g.gz) === VoxelMaterial.Water) {
            continue;
          }
        }
        if (!this.collidesPlayer(clampedX, candidate.y, clampedZ, height)) {
          return { x: clampedX, y: candidate.y, z: clampedZ };
        }
      }
      return null;
    };

    // Prefer dry-land standing -> dry-land crouching -> water standing -> roof (if clear) -> cab fallback
    let chosen = tryCandidates(PLAYER_STAND_HEIGHT, false);
    if (!chosen) {
      chosen = tryCandidates(PLAYER_CROUCH_HEIGHT, false);
      if (chosen) {
        chosenCrouch = true;
      }
    }
    if (!chosen) {
      chosen = tryCandidates(PLAYER_STAND_HEIGHT, true);
    }
    if (!chosen) {
      const roofY = vehicle.y + vehicle.height + 0.25;
      if (!this.collidesPlayer(vehicle.x, roofY, vehicle.z, PLAYER_STAND_HEIGHT)) {
        chosen = { x: vehicle.x, y: roofY, z: vehicle.z };
      } else {
        chosen = { x: vehicle.x, y: vehicle.y, z: vehicle.z };
        chosenCrouch = this.collidesPlayer(vehicle.x, vehicle.y, vehicle.z, PLAYER_STAND_HEIGHT);
      }
    }

    vehicle.occupant = false;
    vehicle.speed *= 0.25;
    this.activeVehicleId = null;
    this.player.x = chosen.x;
    this.player.y = chosen.y;
    this.player.z = chosen.z;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.vz = 0;
    this.player.yaw = vehicle.yaw;
    this.player.pitch = clamp(this.player.pitch, -0.5, 0.5);
    this.player.crouching = chosenCrouch;
    this.player.grounded = chosen.y <= vehicle.y + 0.05;
    this.events.push({ type: "vehicle-exit", vehicleId: vehicle.id });
    return true;
  }

  detonateAt(pos: Vec3, radius = 2.75, strength = 5): number {
    const result = this.world.carveSphere(pos, radius, strength);
    let totalBroken = result.brokenCount;
    this.demolishedVoxels += result.brokenCount;

    this.events.push({ type: "explosion", pos: { ...pos }, radius, strength });
    if (result.brokenCount > 0) {
      this.events.push({
        type: "voxel-break",
        pos: { ...pos },
        material: result.dominantMaterial,
        count: result.brokenCount,
        rgb: result.dominantRgb,
      });
    }

    // Spawn a few fires near broken wood/foliage cells
    for (
      let i = 0;
      i < result.brokenPositions.length && this.fires.length < MAX_FIRE_CELLS;
      i += 4
    ) {
      const p = result.brokenPositions[i];
      if (!p) continue;
      if (
        result.dominantMaterial === VoxelMaterial.Wood ||
        result.dominantMaterial === VoxelMaterial.Foliage
      ) {
        const g = this.world.worldToGrid(p.x, p.y, p.z);
        this.addFireCell(g.gx, g.gy, g.gz, 7.5);
      }
    }

    // Chain-detonate nearby unexploded propane tanks
    const chainRadius = radius + 1.8;
    for (const tank of this.propaneTanks) {
      if (tank.exploded) {
        continue;
      }
      const d = Math.hypot(tank.x - pos.x, tank.y - pos.y, tank.z - pos.z);
      if (d <= chainRadius) {
        if (this.player.carriedPropaneId === tank.id) {
          this.player.carriedPropaneId = null;
        }
        tank.carried = false;
        tank.exploded = true;
        tank.fuseTimer = 0;
        totalBroken += this.detonateAt({ x: tank.x, y: tank.y + 0.5, z: tank.z }, 3.2, 5);
      }
    }

    this.checkAlarmSupportIntegrity();
    return totalBroken;
  }

  placePlankDirect(start: Vec3, end: Vec3): PlacedPlank | null {
    const length = dist3(start, end);
    if (length < PLANK_MIN_LEN || length > PLANK_MAX_LEN + 2.0) {
      return null;
    }
    const plank: PlacedPlank = {
      id: this.nextEntityId++,
      start: { ...start },
      end: { ...end },
      width: PLANK_WIDTH,
      thickness: PLANK_THICKNESS,
      length,
    };
    if (this.planks.length >= MAX_PLACED_PLANKS) {
      this.planks.shift();
    }
    this.planks.push(plank);
    this.events.push({ type: "plank-placed", plank });
    return plank;
  }

  addSprayMarkDirect(pos: Vec3, normal: Vec3, yaw: number, isArrow = true): SprayMark {
    const mark: SprayMark = {
      id: this.nextEntityId++,
      pos: { ...pos },
      normal: { ...normal },
      yaw,
      isArrow,
    };
    if (this.sprayMarks.length >= MAX_SPRAY_MARKS) {
      this.sprayMarks.shift();
    }
    this.sprayMarks.push(mark);
    this.events.push({ type: "spray-painted", mark });
    return mark;
  }

  step(dtSeconds: number, input: FrameInput): void {
    if (!Number.isFinite(dtSeconds) || dtSeconds <= 0 || this.mode !== "playing") {
      return;
    }
    const dt = Math.min(0.1, dtSeconds);

    this.elapsedTime += dt;
    if (this.toastTimer > 0) {
      this.toastTimer = Math.max(0, this.toastTimer - dt);
      if (this.toastTimer === 0) {
        this.toastText = null;
      }
    }

    this.toolCooldown = Math.max(0, this.toolCooldown - dt);
    this.sprayCooldown = Math.max(0, this.sprayCooldown - dt);
    this.player.swingTimer = Math.max(0, this.player.swingTimer - dt);
    this.player.recoilTimer = Math.max(0, this.player.recoilTimer - dt);

    // Camera look (always responsive on foot or inside vehicle)
    this.player.yaw += finiteOrZero(input.lookDeltaYaw);
    this.player.pitch = clamp(
      this.player.pitch + finiteOrZero(input.lookDeltaPitch),
      -MAX_PITCH,
      MAX_PITCH,
    );

    // Tool switching (on foot)
    if (!this.activeVehicleId) {
      const cycleDelta = finiteOrZero(input.cycleToolDelta);
      if (input.directToolSlot !== null && Number.isFinite(input.directToolSlot)) {
        this.selectToolSlot(input.directToolSlot);
      } else if (cycleDelta !== 0) {
        const currentSlot = TOOL_BY_ID[this.selectedTool].slot;
        this.selectToolSlot(currentSlot + cycleDelta);
      }
    }

    // Movement & interaction
    if (this.activeVehicle) {
      this.stepVehicle(dt, input, this.activeVehicle);
      if (input.interactJustPressed) {
        if (
          this.canEscapeNow() &&
          this.isNearEscapeZone(this.activeVehicle.x, this.activeVehicle.z)
        ) {
          this.completeMission();
          return;
        }
        this.exitVehicle();
      }
    } else {
      this.stepPlayer(dt, input);
      if (this.stepInteractions(input)) {
        return;
      }
      if (!this.activeVehicleId) {
        this.stepTools(dt, input);
      }
    }

    // Dynamic world entities
    this.stepBombs(dt);
    this.stepPropaneTanks(dt);
    this.stepFires(dt);
    this.checkAlarmSupportIntegrity();

    // Alarm countdown & final-15s searchlight sweep
    if (this.phase === "alarm") {
      this.alarmTimeRemaining = Math.max(0, this.alarmTimeRemaining - dt);
      if (this.alarmTimeRemaining <= 15) {
        this.searchlightAngle += dt * 0.95;
      }
      if (this.alarmTimeRemaining <= 0) {
        this.triggerFail("SECURITY ARRIVED — TIME EXPIRED!");
      }
    }
  }

  private stepPlayer(dt: number, input: FrameInput): void {
    const p = this.player;

    if (input.crouchJustPressed) {
      if (p.crouching) {
        // Stand up only if headroom is clear
        if (!this.collidesPlayer(p.x, p.y, p.z, PLAYER_STAND_HEIGHT)) {
          p.crouching = false;
        }
      } else {
        p.crouching = true;
      }
    }

    const height = p.crouching ? PLAYER_CROUCH_HEIGHT : PLAYER_STAND_HEIGHT;

    // Check water immersion at feet
    const playerGx = Math.floor(p.x / VOXEL_SIZE);
    const playerGz = Math.floor(p.z / VOXEL_SIZE);
    const feetGy = Math.floor((p.y - 0.1) / VOXEL_SIZE);
    const bodyGy = Math.floor((p.y + 0.15) / VOXEL_SIZE);
    p.inWater =
      this.world.getMaterial(playerGx, feetGy, playerGz) === VoxelMaterial.Water ||
      this.world.getMaterial(playerGx, bodyGy, playerGz) === VoxelMaterial.Water;

    const forwardInput = -finiteOrZero(input.moveY); // W/Up = moveY -1 -> forward +1
    const strafeInput = finiteOrZero(input.moveX);
    const inputMag = Math.hypot(forwardInput, strafeInput);

    // Smooth auto-sprint when pushing forward > 0.8 while standing on dry land
    if (forwardInput > 0.8 && !p.crouching && !p.inWater) {
      p.sprintFactor = Math.min(1, p.sprintFactor + dt * 2.4);
    } else {
      p.sprintFactor = Math.max(0, p.sprintFactor - dt * 4.5);
    }

    const maxMoveSpeed = p.inWater
      ? WATER_SPEED
      : p.crouching
        ? CROUCH_SPEED
        : WALK_SPEED + (SPRINT_SPEED - WALK_SPEED) * p.sprintFactor;

    const sinYaw = Math.sin(p.yaw);
    const cosYaw = Math.cos(p.yaw);
    let moveDirX = sinYaw * forwardInput + cosYaw * strafeInput;
    let moveDirZ = cosYaw * forwardInput - sinYaw * strafeInput;
    if (inputMag > 1) {
      moveDirX /= inputMag;
      moveDirZ /= inputMag;
    }

    p.vx = moveDirX * maxMoveSpeed;
    p.vz = moveDirZ * maxMoveSpeed;

    // Horizontal move with auto-step on X then Z
    this.movePlayerAxis(p.vx * dt, 0, height);
    this.movePlayerAxis(0, p.vz * dt, height);

    // Coyote timer + jump
    if (p.grounded || p.inWater) {
      p.coyoteTimer = COYOTE_TIME;
    } else {
      p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
    }

    if (input.jumpJustPressed && p.coyoteTimer > 0) {
      p.vy = p.inWater ? WATER_JUMP_SPEED : JUMP_SPEED;
      p.grounded = false;
      p.coyoteTimer = 0;
    }

    // Gravity + vertical resolution
    p.vy -= GRAVITY * dt;
    const nextY = p.y + p.vy * dt;

    if (p.vy <= 0) {
      const plankTop = this.findSupportingPlankY(p.x, p.y, p.z, nextY);
      if (
        plankTop !== null &&
        nextY <= plankTop &&
        !this.collidesPlayer(p.x, plankTop, p.z, height)
      ) {
        p.y = plankTop;
        p.vy = 0;
        p.grounded = true;
      } else {
        const floorY = this.findFloorLandingY(p.x, p.y, nextY, p.z);
        if (floorY !== null) {
          p.y = floorY;
          p.vy = 0;
          p.grounded = true;
        } else {
          p.y = nextY;
          p.grounded = false;
          // Buoyancy floor in water so player wades instead of sinking out of bounds
          if (p.y < VOXEL_SIZE * 0.45) {
            p.y = VOXEL_SIZE * 0.45;
            p.vy = 0;
            p.grounded = true;
          }
        }
      }
    } else {
      if (this.collidesPlayer(p.x, nextY, p.z, height)) {
        p.vy = 0;
      } else {
        p.y = Math.min(GRID_Y * VOXEL_SIZE - height, nextY);
      }
      p.grounded = false;
    }

    // Also allow stepping smoothly up onto a diagonal plank while walking forward (only if headroom is clear)
    if (p.grounded) {
      const rampY = this.findSupportingPlankY(p.x, p.y, p.z, p.y - 0.05);
      if (
        rampY !== null &&
        rampY > p.y &&
        rampY - p.y <= PLAYER_STEP_HEIGHT &&
        !this.collidesPlayer(p.x, rampY, p.z, height)
      ) {
        p.y = rampY;
      }
    }

    // Clamp to playable arena
    p.x = clamp(p.x, VOXEL_SIZE * 1.5, WORLD_SIZE_X - VOXEL_SIZE * 1.5);
    p.z = clamp(p.z, VOXEL_SIZE * 1.5, WORLD_SIZE_Z - VOXEL_SIZE * 1.5);

    // Viewmodel walk bob
    const horizSpeed = Math.hypot(p.vx, p.vz);
    if (p.grounded && horizSpeed > 0.3) {
      p.bobPhase += dt * (6.5 + p.sprintFactor * 3.5);
    }
  }

  private movePlayerAxis(dx: number, dz: number, height: number): void {
    if (dx === 0 && dz === 0) {
      return;
    }
    const p = this.player;
    const nx = clamp(p.x + dx, VOXEL_SIZE * 1.5, WORLD_SIZE_X - VOXEL_SIZE * 1.5);
    const nz = clamp(p.z + dz, VOXEL_SIZE * 1.5, WORLD_SIZE_Z - VOXEL_SIZE * 1.5);

    if (!this.collidesPlayer(nx, p.y, nz, height)) {
      p.x = nx;
      p.z = nz;
      return;
    }

    // Auto-step up single-voxel rubble/stairs/ledges (PLAYER_STEP_HEIGHT = 0.82 > VOXEL_SIZE = 0.75)
    if (p.grounded || p.inWater) {
      const steppedY = p.y + PLAYER_STEP_HEIGHT;
      if (!this.collidesPlayer(nx, steppedY, nz, height)) {
        // Settle onto the exact voxel top surface below steppedY
        const gxMin = Math.floor((nx - PLAYER_RADIUS) / VOXEL_SIZE);
        const gxMax = Math.floor((nx + PLAYER_RADIUS) / VOXEL_SIZE);
        const gzMin = Math.floor((nz - PLAYER_RADIUS) / VOXEL_SIZE);
        const gzMax = Math.floor((nz + PLAYER_RADIUS) / VOXEL_SIZE);
        const maxGy = Math.floor((steppedY - 0.02) / VOXEL_SIZE);
        const minGy = Math.floor(p.y / VOXEL_SIZE);
        let topY = p.y;
        for (let gy = maxGy; gy >= minGy; gy -= 1) {
          let solid = false;
          for (let gz = gzMin; gz <= gzMax && !solid; gz += 1) {
            for (let gx = gxMin; gx <= gxMax; gx += 1) {
              if (this.world.isBlocking(gx, gy, gz)) {
                solid = true;
                break;
              }
            }
          }
          if (solid) {
            topY = (gy + 1) * VOXEL_SIZE;
            break;
          }
        }
        p.x = nx;
        p.z = nz;
        p.y = Math.min(steppedY, Math.max(p.y, topY));
      }
    }
  }

  private findFloorLandingY(x: number, prevY: number, nextY: number, z: number): number | null {
    const startGy = Math.floor((prevY + 0.001) / VOXEL_SIZE) - 1;
    const endGy = Math.floor(nextY / VOXEL_SIZE);
    if (startGy < endGy) {
      return null;
    }
    const minGx = Math.floor((x - PLAYER_RADIUS) / VOXEL_SIZE);
    const maxGx = Math.floor((x + PLAYER_RADIUS) / VOXEL_SIZE);
    const minGz = Math.floor((z - PLAYER_RADIUS) / VOXEL_SIZE);
    const maxGz = Math.floor((z + PLAYER_RADIUS) / VOXEL_SIZE);

    for (let gy = startGy; gy >= endGy; gy -= 1) {
      for (let gz = minGz; gz <= maxGz; gz += 1) {
        for (let gx = minGx; gx <= maxGx; gx += 1) {
          if (this.world.isBlocking(gx, gy, gz)) {
            return (gy + 1) * VOXEL_SIZE;
          }
        }
      }
    }
    return null;
  }

  private collidesPlayer(x: number, y: number, z: number, height: number): boolean {
    const minGx = Math.floor((x - PLAYER_RADIUS) / VOXEL_SIZE);
    const maxGx = Math.floor((x + PLAYER_RADIUS) / VOXEL_SIZE);
    const minGy = Math.floor((y + 0.04) / VOXEL_SIZE);
    const maxGy = Math.floor((y + height - 0.04) / VOXEL_SIZE);
    const minGz = Math.floor((z - PLAYER_RADIUS) / VOXEL_SIZE);
    const maxGz = Math.floor((z + PLAYER_RADIUS) / VOXEL_SIZE);

    for (let gy = minGy; gy <= maxGy; gy += 1) {
      for (let gz = minGz; gz <= maxGz; gz += 1) {
        for (let gx = minGx; gx <= maxGx; gx += 1) {
          if (this.world.isBlocking(gx, gy, gz)) {
            return true;
          }
        }
      }
    }
    return false;
  }

  private findSupportingPlankY(
    x: number,
    currentY: number,
    z: number,
    probeY: number,
  ): number | null {
    let bestTop: number | null = null;
    for (const plank of this.planks) {
      const dx = plank.end.x - plank.start.x;
      const dz = plank.end.z - plank.start.z;
      const lenSq = dx * dx + dz * dz;
      const t =
        lenSq > 1e-6
          ? clamp(((x - plank.start.x) * dx + (z - plank.start.z) * dz) / lenSq, 0, 1)
          : 0;
      const cx = plank.start.x + dx * t;
      const cz = plank.start.z + dz * t;
      const perpDist = Math.hypot(x - cx, z - cz);
      if (perpDist > plank.width * 0.5 + PLAYER_RADIUS * 0.65) {
        continue;
      }
      const topY = plank.start.y + (plank.end.y - plank.start.y) * t + plank.thickness * 0.5;
      if (currentY >= topY - PLAYER_STEP_HEIGHT && probeY <= topY + 0.16) {
        if (bestTop === null || topY > bestTop) {
          bestTop = topY;
        }
      }
    }
    return bestTop;
  }

  private stepVehicle(dt: number, input: FrameInput, v: VehicleState): void {
    const forwardInput = -finiteOrZero(input.moveY);
    const throttle = input.fireHeld ? 1 : forwardInput > 0 ? forwardInput : 0;
    const brakeReverse = input.altHeld ? 1 : forwardInput < 0 ? -forwardInput : 0;

    if (throttle > 0) {
      v.speed = Math.min(v.maxSpeed, v.speed + throttle * v.accel * dt);
    } else if (brakeReverse > 0) {
      if (v.speed > 0.4) {
        v.speed = Math.max(0, v.speed - brakeReverse * v.accel * 1.9 * dt);
      } else {
        v.speed = Math.max(-v.maxReverse, v.speed - brakeReverse * v.accel * 0.85 * dt);
      }
    } else {
      // Natural rolling drag
      const drag = 6.5 * dt;
      if (Math.abs(v.speed) <= drag) {
        v.speed = 0;
      } else {
        v.speed -= Math.sign(v.speed) * drag;
      }
    }

    if (input.jumpHeld) {
      const handbrake = 22 * dt;
      if (Math.abs(v.speed) <= handbrake) {
        v.speed = 0;
      } else {
        v.speed -= Math.sign(v.speed) * handbrake;
      }
    }

    const steerTarget = clamp(finiteOrZero(input.moveX), -1, 1) * 0.55;
    v.steerAngle += (steerTarget - v.steerAngle) * Math.min(1, dt * 10);

    if (Math.abs(v.speed) > 0.15) {
      const turnDir = v.speed >= 0 ? 1 : -1;
      const turnRate = 2.4 * Math.min(1, Math.abs(v.speed) / 4.5);
      v.yaw += v.steerAngle * turnRate * turnDir * dt;
    }

    v.wheelSpin += v.speed * dt * 1.8;

    const fwdX = Math.sin(v.yaw);
    const fwdZ = Math.cos(v.yaw);
    const nx = clamp(v.x + fwdX * v.speed * dt, 2.2, WORLD_SIZE_X - 2.2);
    const nz = clamp(v.z + fwdZ * v.speed * dt, 2.2, WORLD_SIZE_Z - 2.2);

    // Prevent driving into deep canal/pool water (check leading bumper in travel direction so reverse always works)
    const leadSign = v.speed >= 0 ? 1 : -1;
    const leadX = nx + fwdX * v.halfLength * 0.72 * leadSign;
    const leadZ = nz + fwdZ * v.halfLength * 0.72 * leadSign;
    const leadGrid = this.world.worldToGrid(leadX, 0.2, leadZ);
    const blockedByWater =
      Math.abs(v.speed) > 0.01 &&
      this.world.getMaterial(leadGrid.gx, 0, leadGrid.gz) === VoxelMaterial.Water;

    // Prevent overlapping other parked vehicles
    let blockedByVehicle = false;
    for (const other of this.vehicles) {
      if (other.id === v.id) continue;
      const minSep = (v.halfWidth + other.halfWidth) * 1.15;
      const curDist = Math.hypot(v.x - other.x, v.z - other.z);
      const nextDist = Math.hypot(nx - other.x, nz - other.z);
      if (nextDist < minSep && nextDist < curDist) {
        blockedByVehicle = true;
        break;
      }
    }

    if (blockedByWater || blockedByVehicle) {
      v.speed = blockedByVehicle && Math.abs(v.speed) > 2 ? -v.speed * 0.15 : 0;
    } else {
      this.resolveVehicleVoxelMovement(v, nx, nz);
    }

    // Ram propane tanks at high speed!
    if (Math.abs(v.speed) >= 4.0) {
      for (const tank of this.propaneTanks) {
        if (tank.exploded || tank.carried) continue;
        const d = Math.hypot(tank.x - v.x, tank.z - v.z);
        if (d <= v.halfLength + 0.5) {
          tank.exploded = true;
          tank.fuseTimer = 0;
          this.detonateAt({ x: tank.x, y: tank.y + 0.5, z: tank.z }, 3.2, 5);
        }
      }
    }

    // Keep player synced to vehicle cab & heading (for Blueprint Map & clean exit orientation)
    this.player.x = v.x;
    this.player.y = v.y + 0.5;
    this.player.z = v.z;
    this.player.yaw = v.yaw;
    this.player.vx = fwdX * v.speed;
    this.player.vz = fwdZ * v.speed;
  }

  private resolveVehicleVoxelMovement(v: VehicleState, nx: number, nz: number): void {
    const sinY = Math.sin(v.yaw);
    const cosY = Math.cos(v.yaw);
    const extentX = Math.abs(cosY) * v.halfWidth + Math.abs(sinY) * v.halfLength;
    const extentZ = Math.abs(sinY) * v.halfWidth + Math.abs(cosY) * v.halfLength;

    const minGx = Math.max(0, Math.floor((nx - extentX) / VOXEL_SIZE));
    const maxGx = Math.min(GRID_X - 1, Math.floor((nx + extentX) / VOXEL_SIZE));
    const minGz = Math.max(0, Math.floor((nz - extentZ) / VOXEL_SIZE));
    const maxGz = Math.min(GRID_Z - 1, Math.floor((nz + extentZ) / VOXEL_SIZE));
    const maxGy = Math.min(GRID_Y - 1, Math.ceil((v.y + v.height) / VOXEL_SIZE));

    const breakableCells: { gx: number; gy: number; gz: number; mat: VoxelMaterial }[] = [];
    let hasUnbreakable = false;

    const moveDx = nx - v.x;
    const moveDz = nz - v.z;

    for (let gy = 1; gy <= maxGy; gy += 1) {
      for (let gz = minGz; gz <= maxGz; gz += 1) {
        const cellZ = (gz + 0.5) * VOXEL_SIZE;
        const wz = cellZ - nz;
        for (let gx = minGx; gx <= maxGx; gx += 1) {
          const mat = this.world.getMaterial(gx, gy, gz);
          if (mat === VoxelMaterial.Air || mat === VoxelMaterial.Water) {
            continue;
          }
          const cellX = (gx + 0.5) * VOXEL_SIZE;
          // Allow backing/driving away from voxels already behind our direction of travel
          const dotMove = (cellX - v.x) * moveDx + (cellZ - v.z) * moveDz;
          if (dotMove < -0.05) {
            continue;
          }
          const wx = cellX - nx;
          // Transform offset into vehicle local frame
          const localForward = wx * sinY + wz * cosY;
          const localRight = wx * cosY - wz * sinY;
          if (
            Math.abs(localForward) <= v.halfLength + VOXEL_SIZE * 0.35 &&
            Math.abs(localRight) <= v.halfWidth + VOXEL_SIZE * 0.35
          ) {
            if (getMaterialHardness(mat) <= v.ramHardness) {
              breakableCells.push({ gx, gy, gz, mat });
            } else {
              hasUnbreakable = true;
            }
          }
        }
      }
    }

    if (breakableCells.length === 0 && !hasUnbreakable) {
      v.x = nx;
      v.z = nz;
      return;
    }

    if (breakableCells.length > 0 && Math.abs(v.speed) >= 2.2) {
      let dominantMat: VoxelMaterial = VoxelMaterial.Brick;
      let rgb: readonly [number, number, number] = [0.62, 0.26, 0.13];
      for (const cell of breakableCells) {
        rgb = this.world.getVoxelRgb(cell.gx, cell.gy, cell.gz);
        dominantMat = cell.mat;
        this.world.setVoxel(cell.gx, cell.gy, cell.gz, VoxelMaterial.Air, 0);
      }
      this.demolishedVoxels += breakableCells.length;
      const ramPos: Vec3 = {
        x: nx + sinY * v.halfLength * Math.sign(v.speed || 1),
        y: v.y + 1.0,
        z: nz + cosY * v.halfLength * Math.sign(v.speed || 1),
      };
      this.events.push({
        type: "voxel-break",
        pos: ramPos,
        material: dominantMat,
        count: breakableCells.length,
        rgb,
      });
      this.events.push({
        type: "vehicle-ram",
        pos: ramPos,
        intensity: clamp(Math.abs(v.speed) / v.maxSpeed, 0.25, 1),
      });
      if (!hasUnbreakable) {
        v.speed *= 0.84;
        v.x = nx;
        v.z = nz;
        return;
      }
    }

    // Blocked by harder material (concrete/steel) or insufficient momentum
    v.speed = Math.abs(v.speed) > 2 ? -v.speed * 0.15 : 0;
  }

  private stepInteractions(input: FrameInput): boolean {
    if (input.interactJustPressed) {
      const prompt = this.computeActivePrompt();
      if (prompt) {
        if (prompt.kind === "escape") {
          this.completeMission();
          return true;
        }
        if (prompt.kind === "target" && prompt.targetId) {
          this.collectTarget(prompt.targetId);
          return false;
        }
        if (prompt.kind === "vehicle" && prompt.targetId) {
          this.enterVehicle(prompt.targetId);
          return false;
        }
      }
    }

    // Alt action: cancel plank anchor OR grab/throw loose propane tank
    if (input.altJustPressed) {
      if (this.plankAnchor) {
        this.plankAnchor = null;
        this.plankPreviewEnd = null;
        this.plankPreviewValid = false;
        this.showToast("PLANK ANCHOR CANCELLED", 1.2);
        return false;
      }

      if (this.player.carriedPropaneId) {
        this.throwCarriedPropane();
        return false;
      }

      const nearestTank = this.findNearestPropaneTank(3.4);
      if (nearestTank) {
        nearestTank.carried = true;
        nearestTank.vx = 0;
        nearestTank.vy = 0;
        nearestTank.vz = 0;
        this.player.carriedPropaneId = nearestTank.id;
        this.showToast("CARRYING PROPANE TANK — ALT TO THROW", 1.8);
      }
    }
    return false;
  }

  private dropCarriedPropane(): void {
    if (!this.player.carriedPropaneId) {
      return;
    }
    const tank = this.propaneTanks.find((t) => t.id === this.player.carriedPropaneId);
    if (tank) {
      tank.carried = false;
    }
    this.player.carriedPropaneId = null;
  }

  private throwCarriedPropane(): void {
    if (!this.player.carriedPropaneId) {
      return;
    }
    const tank = this.propaneTanks.find((t) => t.id === this.player.carriedPropaneId);
    this.player.carriedPropaneId = null;
    if (!tank || tank.exploded) {
      return;
    }
    const dir = getLookDirection(this.player.yaw, this.player.pitch);
    tank.carried = false;
    tank.vx = dir.x * 9.8 + this.player.vx * 0.25;
    tank.vy = dir.y * 9.8 + 2.6;
    tank.vz = dir.z * 9.8 + this.player.vz * 0.25;
  }

  private stepTools(dt: number, input: FrameInput): void {
    this.blowtorchActive = false;
    this.extinguisherActive = false;
    this.sprayActive = false;

    // Live plank preview whenever plank anchor is set
    if (this.selectedTool === "plank-gun" && this.plankAnchor) {
      const hit = this.getAimHit(PLANK_AIM_RANGE);
      if (hit.hit) {
        const len = dist3(this.plankAnchor, hit.point);
        this.plankPreviewEnd = hit.point;
        this.plankPreviewValid = len >= PLANK_MIN_LEN && len <= PLANK_MAX_LEN;
      } else {
        this.plankPreviewEnd = null;
        this.plankPreviewValid = false;
      }
    } else {
      this.plankPreviewEnd = null;
      this.plankPreviewValid = false;
    }

    switch (this.selectedTool) {
      case "sledgehammer":
        if (input.fireJustPressed && this.toolCooldown <= 0) {
          this.useSledgehammer();
        }
        break;
      case "spray-can":
        if ((input.fireJustPressed || input.fireHeld) && this.sprayCooldown <= 0) {
          this.useSprayCan(input.fireJustPressed);
        }
        break;
      case "shotgun":
        if (input.fireJustPressed && this.toolCooldown <= 0) {
          this.useShotgun();
        }
        break;
      case "blowtorch":
        if (input.fireHeld) {
          this.useBlowtorch(dt, input.fireJustPressed);
        }
        break;
      case "plank-gun":
        if (input.fireJustPressed) {
          this.usePlankGun();
        }
        break;
      case "pipe-bomb":
        if (input.fireJustPressed && this.toolCooldown <= 0) {
          this.usePipeBomb();
        }
        break;
      case "extinguisher":
        if (input.fireHeld) {
          this.useExtinguisher(dt, input.fireJustPressed);
        }
        break;
    }
  }

  private consumeAmmo(tool: ToolId, amount: number): boolean {
    if (this.sandbox) {
      return true;
    }
    const current = this.toolAmmo[tool];
    if (current === null) {
      return true;
    }
    if (current < amount) {
      this.showToast(`${TOOL_BY_ID[tool].label.toUpperCase()} EMPTY`, 1.4);
      return false;
    }
    this.toolAmmo[tool] = Math.max(0, Math.round((current - amount) * 10) / 10);
    return true;
  }

  private findPropaneOnRay(origin: Vec3, dir: Vec3, maxDist: number): PropaneTankState | null {
    let best: PropaneTankState | null = null;
    let bestT = maxDist;
    for (const tank of this.propaneTanks) {
      if (tank.exploded || tank.carried) continue;
      const toX = tank.x - origin.x;
      const toY = tank.y + 0.55 - origin.y;
      const toZ = tank.z - origin.z;
      const proj = toX * dir.x + toY * dir.y + toZ * dir.z;
      if (proj < 0 || proj > bestT) continue;
      const perpSq = toX * toX + toY * toY + toZ * toZ - proj * proj;
      if (perpSq <= 0.65 * 0.65) {
        bestT = proj;
        best = tank;
      }
    }
    return best;
  }

  private useSledgehammer(): void {
    this.toolCooldown = 0.36;
    this.player.swingTimer = 0.34;
    const eye = this.getPlayerEyePos();
    const dir = getLookDirection(this.player.yaw, this.player.pitch);
    const hit = this.world.raycast(eye, dir, 3.3);
    const hitTank = this.findPropaneOnRay(eye, dir, 3.2);
    const hitTankCloser =
      hitTank !== null &&
      (!hit.hit ||
        Math.hypot(hitTank.x - eye.x, hitTank.y + 0.55 - eye.y, hitTank.z - eye.z) < hit.distance);
    if (hitTankCloser) {
      hitTank.exploded = true;
      hitTank.fuseTimer = 0;
      this.events.push({
        type: "tool-use",
        tool: "sledgehammer",
        pos: { x: hitTank.x, y: hitTank.y, z: hitTank.z },
      });
      this.detonateAt({ x: hitTank.x, y: hitTank.y + 0.5, z: hitTank.z }, 3.2, 5);
      return;
    }
    const usePos = hit.hit
      ? hit.point
      : { x: eye.x + dir.x * 2, y: eye.y + dir.y * 2, z: eye.z + dir.z * 2 };
    this.events.push({ type: "tool-use", tool: "sledgehammer", pos: usePos });
    if (!hit.hit) {
      return;
    }
    const carveCenter: Vec3 = {
      x: hit.point.x - hit.normal.x * (VOXEL_SIZE * 0.35),
      y: hit.point.y - hit.normal.y * (VOXEL_SIZE * 0.35),
      z: hit.point.z - hit.normal.z * (VOXEL_SIZE * 0.35),
    };
    const res = this.world.carveSphere(carveCenter, 0.85, 3);
    if (res.brokenCount > 0) {
      this.demolishedVoxels += res.brokenCount;
      this.events.push({
        type: "voxel-break",
        pos: hit.point,
        material: res.dominantMaterial,
        count: res.brokenCount,
        rgb: res.dominantRgb,
      });
    } else if (hit.material === VoxelMaterial.Steel) {
      this.showToast("STEEL TOO HARD — USE BLOWTORCH OR PIPE BOMB", 1.8);
    } else if (hit.material === VoxelMaterial.Concrete) {
      this.showToast("CONCRETE TOO HARD — USE PIPE BOMB, PROPANE, OR BLOWTORCH", 1.8);
    }
  }

  private useSprayCan(isArrow: boolean): void {
    const hit = this.getAimHit(4.5);
    if (!hit.hit) {
      return;
    }
    this.sprayActive = true;
    this.sprayCooldown = 0.14;
    const pos: Vec3 = {
      x: hit.point.x + hit.normal.x * 0.03,
      y: hit.point.y + hit.normal.y * 0.03,
      z: hit.point.z + hit.normal.z * 0.03,
    };
    this.addSprayMarkDirect(pos, hit.normal, this.player.yaw, isArrow);
    this.events.push({ type: "tool-use", tool: "spray-can", pos });
  }

  private useShotgun(): void {
    if (!this.consumeAmmo("shotgun", 1)) {
      return;
    }
    this.toolCooldown = 0.45;
    this.player.recoilTimer = 0.25;
    const eye = this.getPlayerEyePos();
    const dir = getLookDirection(this.player.yaw, this.player.pitch);
    const hitTank = this.findPropaneOnRay(eye, dir, 18);
    const hit = this.world.raycast(eye, dir, 18);

    const hitTankCloser =
      hitTank !== null &&
      (!hit.hit ||
        Math.hypot(hitTank.x - eye.x, hitTank.y + 0.55 - eye.y, hitTank.z - eye.z) < hit.distance);

    const impactPos = hitTankCloser
      ? { x: hitTank.x, y: hitTank.y + 0.5, z: hitTank.z }
      : hit.hit
        ? hit.point
        : { x: eye.x + dir.x * 12, y: eye.y + dir.y * 12, z: eye.z + dir.z * 12 };

    this.events.push({ type: "tool-use", tool: "shotgun", pos: impactPos });

    if (hitTankCloser) {
      hitTank.exploded = true;
      hitTank.fuseTimer = 0;
      this.detonateAt(impactPos, 3.2, 5);
      return;
    }

    if (hit.hit) {
      const carveCenter: Vec3 = {
        x: hit.point.x - hit.normal.x * (VOXEL_SIZE * 0.35),
        y: hit.point.y - hit.normal.y * (VOXEL_SIZE * 0.35),
        z: hit.point.z - hit.normal.z * (VOXEL_SIZE * 0.35),
      };
      const res = this.world.carveSphere(carveCenter, 1.08, 3);
      if (res.brokenCount > 0) {
        this.demolishedVoxels += res.brokenCount;
        this.events.push({
          type: "voxel-break",
          pos: hit.point,
          material: res.dominantMaterial,
          count: res.brokenCount,
          rgb: res.dominantRgb,
        });
      } else if (hit.material === VoxelMaterial.Steel) {
        this.showToast("STEEL TOO HARD — USE BLOWTORCH OR PIPE BOMB", 1.8);
      } else if (hit.material === VoxelMaterial.Concrete) {
        this.showToast("CONCRETE TOO HARD — USE PIPE BOMB, PROPANE, OR BLOWTORCH", 1.8);
      }
    }
  }

  private useBlowtorch(dt: number, justPressed = false): void {
    const fuelCost = dt * 12;
    if (!this.sandbox && (this.toolAmmo.blowtorch ?? 0) <= 0) {
      if (justPressed) {
        this.showToast("BLOWTORCH EMPTY", 1.4);
      }
      return;
    }
    this.blowtorchActive = true;
    if (!this.sandbox) {
      this.toolAmmo.blowtorch = Math.max(0, (this.toolAmmo.blowtorch ?? 0) - fuelCost);
    }
    this.torchTickAccum += dt;
    if (this.torchTickAccum < 0.12) {
      return;
    }
    this.torchTickAccum = 0;

    const eye = this.getPlayerEyePos();
    const dir = getLookDirection(this.player.yaw, this.player.pitch);

    const hit = this.world.raycast(eye, dir, 2.9);
    const hitTank = this.findPropaneOnRay(eye, dir, 2.8);
    if (
      hitTank &&
      hitTank.fuseTimer <= 0 &&
      (!hit.hit ||
        Math.hypot(hitTank.x - eye.x, hitTank.y + 0.55 - eye.y, hitTank.z - eye.z) < hit.distance)
    ) {
      hitTank.fuseTimer = 1.6;
      this.showToast("PROPANE TANK IGNITED!", 1.4);
    }

    if (!hit.hit) {
      return;
    }
    this.events.push({ type: "tool-use", tool: "blowtorch", pos: hit.point });
    const targetCenter = this.world.gridToWorldCenter(hit.gx, hit.gy, hit.gz);
    const res = this.world.carveSphere(targetCenter, 0.78, 5);
    if (res.brokenCount > 0) {
      this.demolishedVoxels += res.brokenCount;
      this.events.push({
        type: "voxel-break",
        pos: hit.point,
        material: res.dominantMaterial,
        count: res.brokenCount,
        rgb: res.dominantRgb,
      });
      if (
        res.dominantMaterial === VoxelMaterial.Wood ||
        res.dominantMaterial === VoxelMaterial.Foliage
      ) {
        this.addFireCell(hit.gx, hit.gy, hit.gz, 8.0);
      }
    }
  }

  private usePlankGun(): void {
    const hit = this.getAimHit(PLANK_AIM_RANGE);
    if (!hit.hit) {
      this.showToast("AIM AT A SOLID SURFACE TO ANCHOR PLANK", 1.5);
      return;
    }
    if (!this.plankAnchor) {
      if (!this.sandbox && (this.toolAmmo["plank-gun"] ?? 0) < 1) {
        this.showToast("PLANK GUN EMPTY", 1.4);
        return;
      }
      this.plankAnchor = { ...hit.point };
      this.plankPreviewEnd = { ...hit.point };
      this.plankPreviewValid = false;
      this.showToast("ANCHOR SET — CLICK SECOND POINT (ALT TO CANCEL)", 2.0);
      return;
    }

    const len = dist3(this.plankAnchor, hit.point);
    if (len < PLANK_MIN_LEN || len > PLANK_MAX_LEN) {
      this.showToast("PLANK SPAN MUST BE 0.6m – 6.5m", 1.5);
      return;
    }
    if (!this.consumeAmmo("plank-gun", 1)) {
      this.plankAnchor = null;
      return;
    }
    const plank = this.placePlankDirect(this.plankAnchor, hit.point);
    if (plank) {
      this.events.push({ type: "tool-use", tool: "plank-gun", pos: hit.point });
    }
    this.plankAnchor = null;
    this.plankPreviewEnd = null;
    this.plankPreviewValid = false;
  }

  private usePipeBomb(): void {
    if (this.bombs.length >= MAX_THROWN_BOMBS) {
      this.showToast("MAX ACTIVE PIPE BOMBS REACHED", 1.2);
      return;
    }
    if (!this.consumeAmmo("pipe-bomb", 1)) {
      return;
    }
    this.toolCooldown = 0.42;
    const eye = this.getPlayerEyePos();
    const dir = getLookDirection(this.player.yaw, this.player.pitch);
    const bomb: ThrownBomb = {
      id: this.nextEntityId++,
      x: eye.x + dir.x * 0.65,
      y: eye.y + dir.y * 0.65,
      z: eye.z + dir.z * 0.65,
      vx: dir.x * 13.5 + this.player.vx * 0.25,
      vy: dir.y * 13.5 + 3.0,
      vz: dir.z * 13.5 + this.player.vz * 0.25,
      fuseRemaining: 2.0,
      exploded: false,
    };
    this.bombs.push(bomb);
    this.events.push({
      type: "tool-use",
      tool: "pipe-bomb",
      pos: { x: bomb.x, y: bomb.y, z: bomb.z },
    });
  }

  private useExtinguisher(dt: number, justPressed = false): void {
    if (!this.sandbox && (this.toolAmmo.extinguisher ?? 0) <= 0) {
      if (justPressed) {
        this.showToast("EXTINGUISHER EMPTY", 1.4);
      }
      return;
    }
    this.extinguisherActive = true;
    if (!this.sandbox) {
      this.toolAmmo.extinguisher = Math.max(0, (this.toolAmmo.extinguisher ?? 0) - dt * 15);
    }
    this.foamTickAccum += dt;
    if (this.foamTickAccum < 0.1) {
      return;
    }
    this.foamTickAccum = 0;

    const eye = this.getPlayerEyePos();
    const dir = getLookDirection(this.player.yaw, this.player.pitch);
    const hit = this.world.raycast(eye, dir, 6.0);
    const sprayCenter = hit.hit
      ? hit.point
      : { x: eye.x + dir.x * 4.5, y: eye.y + dir.y * 4.5, z: eye.z + dir.z * 4.5 };

    let putOut = 0;
    for (let i = this.fires.length - 1; i >= 0; i -= 1) {
      const f = this.fires[i];
      if (!f) continue;
      const fc = this.world.gridToWorldCenter(f.gx, f.gy, f.gz);
      if (dist3(fc, sprayCenter) <= 2.5 || dist3(fc, eye) <= 2.4) {
        this.fires.splice(i, 1);
        putOut += 1;
      }
    }

    // Douse ignited propane tank fuses too
    for (const tank of this.propaneTanks) {
      if (!tank.exploded && tank.fuseTimer > 0 && dist3(tank, sprayCenter) <= 2.6) {
        tank.fuseTimer = 0;
        putOut += 1;
      }
    }

    if (putOut > 0) {
      this.events.push({ type: "fire-extinguished", pos: sprayCenter });
    }
  }

  private stepBombs(dt: number): void {
    for (let i = this.bombs.length - 1; i >= 0; i -= 1) {
      const b = this.bombs[i];
      if (!b || b.exploded) {
        this.bombs.splice(i, 1);
        continue;
      }
      b.vy -= 18 * dt;

      // Resolve X, Z, Y independently so bombs bounce cleanly off walls, ceilings, and 2nd-floor slabs
      const nx = clamp(b.x + b.vx * dt, VOXEL_SIZE, WORLD_SIZE_X - VOXEL_SIZE);
      const gx = this.world.worldToGrid(nx, b.y, b.z);
      if (this.world.isBlocking(gx.gx, gx.gy, gx.gz)) {
        b.vx *= -0.4;
      } else {
        b.x = nx;
      }

      const nz = clamp(b.z + b.vz * dt, VOXEL_SIZE, WORLD_SIZE_Z - VOXEL_SIZE);
      const gz = this.world.worldToGrid(b.x, b.y, nz);
      if (this.world.isBlocking(gz.gx, gz.gy, gz.gz)) {
        b.vz *= -0.4;
      } else {
        b.z = nz;
      }

      const ny = Math.max(VOXEL_SIZE + 0.12, b.y + b.vy * dt);
      const gy = this.world.worldToGrid(b.x, ny, b.z);
      if (this.world.isBlocking(gy.gx, gy.gy, gy.gz)) {
        if (b.vy < 0) {
          b.y = (gy.gy + 1) * VOXEL_SIZE + 0.12;
          b.vy = Math.abs(b.vy) > 1.2 ? -b.vy * 0.28 : 0;
          b.vx *= 0.8;
          b.vz *= 0.8;
        } else {
          b.vy = -b.vy * 0.25;
        }
      } else {
        b.y = ny;
        if (b.y <= VOXEL_SIZE + 0.14) {
          b.vy = Math.abs(b.vy) > 1.2 ? -b.vy * 0.28 : 0;
          b.vx *= 0.82;
          b.vz *= 0.82;
        }
      }

      b.fuseRemaining -= dt;
      if (b.fuseRemaining <= 0) {
        b.exploded = true;
        this.detonateAt({ x: b.x, y: b.y, z: b.z }, 2.75, 5);
        this.bombs.splice(i, 1);
      }
    }
  }

  private stepPropaneTanks(dt: number): void {
    let eye: Vec3 | null = null;
    let dir: Vec3 | null = null;

    for (const tank of this.propaneTanks) {
      if (tank.exploded) {
        continue;
      }
      if (tank.carried) {
        eye ??= this.getPlayerEyePos();
        dir ??= getLookDirection(this.player.yaw, this.player.pitch);
        // Clamp carry distance against walls so the tank never clips through solid geometry
        const wallHit = this.world.raycast(eye, dir, 1.45);
        const holdDist = wallHit.hit ? Math.max(0.55, wallHit.distance - 0.35) : 1.35;
        tank.x = clamp(eye.x + dir.x * holdDist, VOXEL_SIZE, WORLD_SIZE_X - VOXEL_SIZE);
        tank.y = Math.max(VOXEL_SIZE, eye.y + dir.y * holdDist - 0.35);
        tank.z = clamp(eye.z + dir.z * holdDist, VOXEL_SIZE, WORLD_SIZE_Z - VOXEL_SIZE);
        tank.yaw = this.player.yaw;
      } else {
        const speed = Math.hypot(tank.vx, tank.vy, tank.vz);
        const underGx = Math.floor(tank.x / VOXEL_SIZE);
        const underGy = Math.floor((tank.y - 0.04) / VOXEL_SIZE);
        const underGz = Math.floor(tank.z / VOXEL_SIZE);
        const hasFloorSupport =
          tank.y <= VOXEL_SIZE + 0.02 || this.world.isBlocking(underGx, underGy, underGz);

        if (speed > 0.05 || !hasFloorSupport) {
          tank.vy -= 18 * dt;
          const nx = clamp(tank.x + tank.vx * dt, VOXEL_SIZE, WORLD_SIZE_X - VOXEL_SIZE);
          const nz = clamp(tank.z + tank.vz * dt, VOXEL_SIZE, WORLD_SIZE_Z - VOXEL_SIZE);
          const horizGx = Math.floor(nx / VOXEL_SIZE);
          const horizGy = Math.floor((tank.y + 0.35) / VOXEL_SIZE);
          const horizGz = Math.floor(nz / VOXEL_SIZE);
          if (this.world.isBlocking(horizGx, horizGy, horizGz)) {
            if (speed > 7.2) {
              tank.exploded = true;
              tank.fuseTimer = 0;
              this.detonateAt({ x: tank.x, y: tank.y + 0.5, z: tank.z }, 3.2, 5);
              continue;
            }
            tank.vx *= -0.3;
            tank.vz *= -0.3;
          } else {
            tank.x = nx;
            tank.z = nz;
          }

          const ny = Math.max(VOXEL_SIZE, tank.y + tank.vy * dt);
          const floorGx = Math.floor(tank.x / VOXEL_SIZE);
          const floorGy = Math.floor((ny - 0.02) / VOXEL_SIZE);
          const floorGz = Math.floor(tank.z / VOXEL_SIZE);
          if (tank.vy <= 0 && this.world.isBlocking(floorGx, floorGy, floorGz)) {
            if (speed > 8.5) {
              tank.exploded = true;
              tank.fuseTimer = 0;
              this.detonateAt({ x: tank.x, y: tank.y + 0.5, z: tank.z }, 3.2, 5);
              continue;
            }
            tank.y = (floorGy + 1) * VOXEL_SIZE;
            tank.vy = 0;
            tank.vx *= 0.8;
            tank.vz *= 0.8;
          } else {
            tank.y = ny;
            if (tank.y <= VOXEL_SIZE + 0.02) {
              tank.vx *= 0.8;
              tank.vz *= 0.8;
              tank.vy = 0;
            }
          }
        }
      }

      if (tank.fuseTimer > 0) {
        tank.fuseTimer -= dt;
        if (tank.fuseTimer <= 0) {
          if (this.player.carriedPropaneId === tank.id) {
            this.player.carriedPropaneId = null;
          }
          tank.carried = false;
          tank.exploded = true;
          this.detonateAt({ x: tank.x, y: tank.y + 0.5, z: tank.z }, 3.2, 5);
        }
      }
    }
  }

  private addFireCell(gx: number, gy: number, gz: number, life: number): void {
    if (this.fires.length >= MAX_FIRE_CELLS || gy < 1 || !this.world.isInBounds(gx, gy, gz)) {
      return;
    }
    if (this.fires.some((f) => f.gx === gx && f.gy === gy && f.gz === gz)) {
      return;
    }
    this.fires.push({ gx, gy, gz, life });
  }

  private stepFires(dt: number): void {
    if (this.fires.length === 0) {
      return;
    }
    this.fireTickAccum += dt;
    const doSpread = this.fireTickAccum >= 1.2;
    if (doSpread) {
      this.fireTickAccum = 0;
    }

    for (let i = this.fires.length - 1; i >= 0; i -= 1) {
      const f = this.fires[i];
      if (!f) continue;
      f.life -= dt;
      if (f.life <= 0) {
        this.fires.splice(i, 1);
        continue;
      }
      if (doSpread && this.fires.length < MAX_FIRE_CELLS) {
        const offsets: readonly (readonly [number, number, number])[] = [
          [1, 0, 0],
          [-1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
          [0, 0, -1],
        ];
        const pick = offsets[Math.floor(this.nextRand() * offsets.length)];
        if (pick) {
          const ngx = f.gx + pick[0];
          const ngy = f.gy + pick[1];
          const ngz = f.gz + pick[2];
          const mat = this.world.getMaterial(ngx, ngy, ngz);
          if (mat === VoxelMaterial.Wood || mat === VoxelMaterial.Foliage) {
            if (this.world.setVoxel(ngx, ngy, ngz, VoxelMaterial.Air, 0)) {
              this.demolishedVoxels += 1;
              this.addFireCell(ngx, ngy, ngz, 6.5);
            }
          }
        }
      }
    }
  }

  private checkAlarmSupportIntegrity(): void {
    if (this.sandbox || this.phase !== "planning" || this.mode !== "playing") {
      return;
    }
    for (const target of this.targets) {
      if (
        target.collected ||
        target.alarmTripped ||
        !target.alarmWired ||
        !target.alarmSupportVoxel
      ) {
        continue;
      }
      const sup = target.alarmSupportVoxel;
      const mat = this.world.getMaterial(sup.x, sup.y, sup.z);
      if (mat === VoxelMaterial.Air) {
        target.alarmTripped = true;
        this.triggerAlarm(`${target.label} alarm wire severed!`);
        return;
      }
    }
  }

  private getTargetCounts(): {
    readonly requiredCollected: number;
    readonly requiredTotal: number;
    readonly optionalCollected: number;
    readonly optionalTotal: number;
  } {
    let requiredCollected = 0;
    let requiredTotal = 0;
    let optionalCollected = 0;
    let optionalTotal = 0;
    for (const t of this.targets) {
      if (t.required) {
        requiredTotal += 1;
        if (t.collected) requiredCollected += 1;
      } else {
        optionalTotal += 1;
        if (t.collected) optionalCollected += 1;
      }
    }
    return { requiredCollected, requiredTotal, optionalCollected, optionalTotal };
  }

  private getRemainingRequiredCount(): number {
    const counts = this.getTargetCounts();
    return Math.max(0, counts.requiredTotal - counts.requiredCollected);
  }

  private canEscapeNow(): boolean {
    const counts = this.getTargetCounts();
    return counts.requiredTotal > 0 && counts.requiredCollected >= counts.requiredTotal;
  }

  private isNearEscapeZone(x: number, z: number): boolean {
    return (
      Math.hypot(x - this.mission.escapeZonePos.x, z - this.mission.escapeZonePos.z) <=
      this.mission.escapeZoneRadius
    );
  }

  private hasLineOfSight(from: Vec3, to: Vec3, clearance = 0.35): boolean {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist <= clearance) {
      return true;
    }
    const maxRay = Math.max(0.05, dist - clearance);
    const hit = this.world.raycast(from, { x: dx, y: dy, z: dz }, maxRay);
    return !hit.hit;
  }

  private findNearestPropaneTank(maxDist: number): PropaneTankState | null {
    const chest: Vec3 = { x: this.player.x, y: this.player.y + 1.0, z: this.player.z };
    let best: PropaneTankState | null = null;
    let bestD = maxDist;
    for (const tank of this.propaneTanks) {
      if (tank.exploded || tank.carried) continue;
      const d = Math.hypot(tank.x - this.player.x, tank.y - this.player.y, tank.z - this.player.z);
      if (
        d <= bestD &&
        this.hasLineOfSight(chest, { x: tank.x, y: tank.y + 0.55, z: tank.z }, 0.4)
      ) {
        bestD = d;
        best = tank;
      }
    }
    return best;
  }

  computeActivePrompt(canEscape?: boolean): ActivePrompt | null {
    if (this.mode !== "playing") {
      return null;
    }

    const escapeReady = canEscape ?? this.canEscapeNow();
    const activeVeh = this.activeVehicle;
    if (activeVeh) {
      if (escapeReady && this.isNearEscapeZone(activeVeh.x, activeVeh.z)) {
        return { kind: "escape", label: "ESCAPE IN VAN!", actionKey: "interact" };
      }
      return {
        kind: "vehicle",
        label: `EXIT ${activeVeh.label.toUpperCase()}`,
        actionKey: "interact",
        targetId: activeVeh.id,
      };
    }

    if (escapeReady && this.isNearEscapeZone(this.player.x, this.player.z)) {
      return { kind: "escape", label: "ESCAPE IN VAN!", actionKey: "interact" };
    }

    const chest: Vec3 = { x: this.player.x, y: this.player.y + 1.0, z: this.player.z };

    // Nearest unobstructed heist target within 2.8m
    let bestTarget: HeistTargetState | null = null;
    let bestTargetDist = 2.8;
    for (const t of this.targets) {
      if (t.collected) continue;
      const d = Math.hypot(
        t.pos.x - this.player.x,
        t.pos.y - this.player.y,
        t.pos.z - this.player.z,
      );
      if (
        d <= bestTargetDist &&
        this.hasLineOfSight(chest, { x: t.pos.x, y: t.pos.y + 0.55, z: t.pos.z }, 0.45)
      ) {
        bestTargetDist = d;
        bestTarget = t;
      }
    }
    if (bestTarget) {
      const alarmTag =
        bestTarget.alarmWired && !this.sandbox && this.phase === "planning" ? " (ALARM!)" : "";
      return {
        kind: "target",
        label: `STEAL ${bestTarget.label.toUpperCase()}${alarmTag}`,
        actionKey: "interact",
        targetId: bestTarget.id,
      };
    }

    // Nearest unobstructed vehicle within 3.8m
    let bestVehicle: VehicleState | null = null;
    let bestVehicleDist = 3.8;
    for (const v of this.vehicles) {
      const d = Math.hypot(v.x - this.player.x, v.z - this.player.z);
      if (
        d <= bestVehicleDist &&
        Math.abs(v.y - this.player.y) <= 2.2 &&
        this.hasLineOfSight(chest, { x: v.x, y: v.y + 1.0, z: v.z }, 1.2)
      ) {
        bestVehicleDist = d;
        bestVehicle = v;
      }
    }
    if (bestVehicle) {
      return {
        kind: "vehicle",
        label: `DRIVE ${bestVehicle.label.toUpperCase()}`,
        actionKey: "interact",
        targetId: bestVehicle.id,
      };
    }

    if (this.plankAnchor) {
      return {
        kind: "plank-anchor",
        label: this.plankPreviewValid
          ? "PLACE PLANK / ALT CANCEL"
          : "AIM SECOND POINT / ALT CANCEL",
        actionKey: "fire",
      };
    }

    if (this.player.carriedPropaneId) {
      return { kind: "propane", label: "THROW PROPANE TANK", actionKey: "alt" };
    }

    const nearTank = this.findNearestPropaneTank(3.2);
    if (nearTank) {
      return {
        kind: "propane",
        label: "GRAB PROPANE TANK",
        actionKey: "alt",
        targetId: nearTank.id,
      };
    }

    return null;
  }

  getHudSnapshot(
    overlay: ActiveOverlay,
    inputMode: InputMode,
    pointerLocked: boolean,
    progress: Readonly<Record<MissionId, MissionProgressRecord>>,
  ): HudSnapshot {
    const counts = this.getTargetCounts();
    const canEscape = counts.requiredTotal > 0 && counts.requiredCollected >= counts.requiredTotal;
    const v = this.activeVehicle;
    return {
      mode: this.mode,
      phase: this.phase,
      overlay,
      mission: this.mission,
      missionId: this.missionId,
      sandbox: this.sandbox,
      relaxedTimer: this.relaxedTimer,
      requiredCollected: counts.requiredCollected,
      requiredTotal: counts.requiredTotal,
      optionalCollected: counts.optionalCollected,
      optionalTotal: counts.optionalTotal,
      alarmTimeRemaining: this.alarmTimeRemaining,
      alarmDuration: this.alarmDuration,
      canEscape,
      hasPrepSnapshot: this.hasPrepSnapshot,
      selectedTool: this.selectedTool,
      selectedToolSlot: TOOL_BY_ID[this.selectedTool].slot,
      toolAmmo: this.toolAmmo,
      plankAnchorActive: this.plankAnchor !== null,
      carryingPropane: this.player.carriedPropaneId !== null,
      activeVehicle: v
        ? {
            id: v.id,
            label: v.label,
            speedKmh: Math.round(Math.abs(v.speed) * 3.6),
          }
        : null,
      prompt: this.computeActivePrompt(canEscape),
      toastText: this.toastText,
      demolishedVoxels: this.demolishedVoxels,
      endSummary: this.endSummary,
      progress,
      inputMode,
      pointerLocked,
    };
  }

  getDebugSummary(): SimDebugSummary {
    const counts = this.getTargetCounts();
    return {
      mode: this.mode,
      phase: this.phase,
      missionId: this.missionId,
      sandbox: this.sandbox,
      relaxedTimer: this.relaxedTimer,
      worldRevision: this.worldRevision,
      selectedTool: this.selectedTool,
      selectedToolSlot: TOOL_BY_ID[this.selectedTool].slot,
      requiredCollected: counts.requiredCollected,
      requiredTotal: counts.requiredTotal,
      optionalCollected: counts.optionalCollected,
      optionalTotal: counts.optionalTotal,
      alarmTimeRemaining: Math.round(this.alarmTimeRemaining * 100) / 100,
      hasPrepSnapshot: this.hasPrepSnapshot,
      plankCount: this.planks.length,
      sprayCount: this.sprayMarks.length,
      demolishedVoxels: this.demolishedVoxels,
      activeVehicleId: this.activeVehicleId,
      playerPos: {
        x: Math.round(this.player.x * 100) / 100,
        y: Math.round(this.player.y * 100) / 100,
        z: Math.round(this.player.z * 100) / 100,
        yaw: Math.round(this.player.yaw * 100) / 100,
        pitch: Math.round(this.player.pitch * 100) / 100,
      },
    };
  }
}
