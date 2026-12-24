import { System, SystemType, type Actor, type Query, type World } from "excalibur";
import type { InputBinding, InputReader } from "../../../shared/input.ts";
import type { HighwayAudioEngine } from "../audio/highwayAudio.ts";
import { isLiveActor } from "../../../shared/poolable.ts";
import { VehicleComponent } from "../components/vehicleComponent.ts";
import {
  ACCEL_MPH_PER_SEC,
  BRAKE_MPH_PER_SEC,
  COAST_DECEL_MPH_PER_SEC,
  CRUISE_SPEED_MPH,
  GADGET_SPECS,
  MAX_SPEED_MPH,
  MG_BULLET_DAMAGE,
  MG_BULLET_LIFETIME_SEC,
  MG_BULLET_SPEED,
  MG_FIRE_COOLDOWN_SEC,
  MIN_SPEED_MPH,
  PLAYER_BASE_Y,
  PLAYER_BRAKE_Y,
  PLAYER_FAST_Y,
  PLAYER_LATERAL_ACCEL,
  PLAYER_LATERAL_FRICTION,
  PLAYER_MAX_X,
  PLAYER_MIN_X,
  PLAYER_STEER_MAX_VEL,
  ROAD_LEFT_X,
  ROAD_RIGHT_X,
  ROCKET_BLAST_RADIUS,
  ROCKET_DAMAGE,
  ROCKET_LIFETIME_SEC,
  ROCKET_SPEED,
  SKID_MARK_INTERVAL_SEC,
  VAN_CRUISE_SPEED_MPH,
  VAN_DOCK_SCORE,
  VAN_REPAIR_HP,
} from "../config.ts";
import { getPlayerVehicleGraphic, getWeaponsVanGraphic } from "../entities/vehicleGraphics.ts";
import type { HighwayEntityPools } from "../scene/entityPools.ts";
import type { HighwayMatchState } from "../state/matchState.ts";

export interface DriveControls {
  readonly steerX: number;
  readonly accelerate: boolean;
  readonly brake: boolean;
  readonly fireGuns: boolean;
  readonly deployGadget: boolean;
}

const KB_BINDING = { kind: "keyboard-mouse" } as const;
const GAMEPAD_BINDINGS: readonly InputBinding[] = [
  { kind: "gamepad", index: 0 },
  { kind: "gamepad", index: 1 },
  { kind: "gamepad", index: 2 },
  { kind: "gamepad", index: 3 },
];
const EMPTY_PAD_INDICES: readonly number[] = [];

export function readDriveControls(input: InputReader): DriveControls {
  if (input.getChannelSnapshot) {
    const kb = input.getChannelSnapshot(KB_BINDING);
    const padIndices = input.getConnectedGamepadIndices?.() ?? EMPTY_PAD_INDICES;

    let padSteerX = 0;
    let padAccel = false;
    let padBrake = false;
    let padFireGuns = false;
    let padDeployGadget = false;

    for (const idx of padIndices) {
      const binding = GAMEPAD_BINDINGS[idx] ?? { kind: "gamepad", index: idx };
      const pad = input.getChannelSnapshot(binding);
      const dpadX = (pad.held.dpadRight ? 1 : 0) - (pad.held.dpadLeft ? 1 : 0);
      const steerCandidate = Math.abs(pad.moveX) >= Math.abs(dpadX) ? pad.moveX : dpadX;
      if (Math.abs(steerCandidate) > Math.abs(padSteerX)) {
        padSteerX = steerCandidate;
      }
      if (pad.held.triggerRight) padAccel = true;
      if (pad.held.triggerLeft) padBrake = true;
      if (pad.held.bumperRight) padFireGuns = true;
      if (pad.justPressed.actionPrimary) padDeployGadget = true;
    }

    const steerX = Math.abs(padSteerX) > Math.abs(kb.moveX) ? padSteerX : kb.moveX;
    return {
      steerX,
      // Xbox: RT accelerates, LT brakes; Keyboard: W/Up accelerates, S/Down brakes
      accelerate: padAccel || kb.held.up,
      brake: padBrake || kb.held.down,
      // Xbox: RB fires MGs; Mouse: Left Click fires MGs (F/Shift do nothing)
      fireGuns: padFireGuns || kb.held.triggerRight,
      // Xbox: A deploys gadget; Keyboard/Mouse: Right Click or E deploys gadget (Space/Enter do nothing)
      deployGadget: padDeployGadget || kb.justPressed.triggerLeft,
    };
  }

  // Fallback for minimal mock InputReaders without channel separation
  const snap = input.getSnapshot();
  if (snap.gamepadConnected) {
    const dpadX = (snap.held.dpadRight ? 1 : 0) - (snap.held.dpadLeft ? 1 : 0);
    return {
      steerX: Math.abs(snap.moveX) >= Math.abs(dpadX) ? snap.moveX : dpadX,
      accelerate: snap.held.triggerRight,
      brake: snap.held.triggerLeft,
      fireGuns: snap.held.bumperRight,
      deployGadget: snap.justPressed.actionPrimary,
    };
  }

  return {
    steerX: snap.moveX,
    accelerate: snap.held.up,
    brake: snap.held.down,
    fireGuns: snap.held.triggerRight,
    deployGadget: snap.justPressed.triggerLeft,
  };
}

const MG_OFFSETS: readonly number[] = [-11, 11];
const ROCKET_OFFSETS: readonly number[] = [-10, 10];

export class PlayerDriveSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly vehicleQuery: Query<typeof VehicleComponent>;
  private lastSpriteState = -1;
  private skidAccumSec = 0;

  constructor(
    world: World,
    private readonly input: InputReader,
    private readonly state: HighwayMatchState,
    private readonly audio: HighwayAudioEngine,
    private readonly pools: HighwayEntityPools,
  ) {
    super();
    this.vehicleQuery = world.query([VehicleComponent]);
  }

  reset(): void {
    this.lastSpriteState = -1;
    this.skidAccumSec = 0;
  }

  override onUpdate(elapsedMs: number): void {
    if (!this.state.shouldUpdateSim()) {
      return;
    }

    const dtSec = Math.min(0.05, Math.max(0, elapsedMs / 1000));
    let playerActor = null;
    let vanActor = null;
    for (const entity of this.vehicleQuery.entities) {
      if (!isLiveActor(entity)) continue;
      const v = entity.get(VehicleComponent);
      if (v.kind === "player") {
        playerActor = entity;
      } else if (v.kind === "weapons_van") {
        vanActor = entity;
      }
    }

    if (!playerActor) {
      return;
    }

    const player = playerActor.get(VehicleComponent);
    player.ageSec += dtSec;
    if (player.invulnTimerSec > 0) {
      player.invulnTimerSec = Math.max(0, player.invulnTimerSec - dtSec);
    }
    if (player.ramCooldownSec > 0) {
      player.ramCooldownSec = Math.max(0, player.ramCooldownSec - dtSec);
    }
    if (player.fireCooldownSec > 0) {
      player.fireCooldownSec = Math.max(0, player.fireCooldownSec - dtSec);
    }
    if (player.hitFlashSec > 0) {
      player.hitFlashSec = Math.max(0, player.hitFlashSec - dtSec);
    }

    // Handle active Weapons Van docking lock-in animation
    if (this.state.isDocking) {
      player.isSpinningOut = false;
      player.spinTimerSec = 0;
      player.spinReason = "none";
      player.lateralVel = 0;
      this.state.playerBraking = false;
      this.state.dockingTimerSec = Math.max(0, this.state.dockingTimerSec - dtSec);
      this.state.speedMph += (VAN_CRUISE_SPEED_MPH - this.state.speedMph) * Math.min(1, dtSec * 8);
      if (vanActor) {
        playerActor.pos.x += (vanActor.pos.x - playerActor.pos.x) * Math.min(1, dtSec * 14);
        const dockY = vanActor.pos.y + 42;
        playerActor.pos.y += (dockY - playerActor.pos.y) * Math.min(1, dtSec * 12);
      }
      player.leanAngle *= Math.exp(-12 * dtSec);
      playerActor.rotation = player.leanAngle;
      playerActor.graphics.opacity = 0.55;
      this.audio.setSpeedMph(this.state.speedMph);

      if (this.state.dockingTimerSec <= 0) {
        this.completeDocking(playerActor, vanActor);
      }
      return;
    }

    const controls = readDriveControls(this.input);
    const guardActive = this.state.pauseResumeGuardFrames > 0;
    if (guardActive) {
      this.state.pauseResumeGuardFrames -= 1;
    }

    // Speed control (RT accelerates, LT brakes, otherwise gently coasts toward cruise speed)
    this.state.playerBraking = controls.brake && !controls.accelerate;
    if (controls.accelerate && !controls.brake) {
      this.state.speedMph = Math.min(
        MAX_SPEED_MPH,
        this.state.speedMph + ACCEL_MPH_PER_SEC * dtSec,
      );
    } else if (controls.brake && !controls.accelerate) {
      this.state.speedMph = Math.max(
        MIN_SPEED_MPH,
        this.state.speedMph - BRAKE_MPH_PER_SEC * dtSec,
      );
    } else if (this.state.speedMph > CRUISE_SPEED_MPH) {
      this.state.speedMph = Math.max(
        CRUISE_SPEED_MPH,
        this.state.speedMph - COAST_DECEL_MPH_PER_SEC * dtSec,
      );
    } else if (this.state.speedMph < CRUISE_SPEED_MPH) {
      this.state.speedMph = Math.min(
        CRUISE_SPEED_MPH,
        this.state.speedMph + COAST_DECEL_MPH_PER_SEC * 0.85 * dtSec,
      );
    }

    // Slight drag when wheels dip onto the gravel shoulder
    const onShoulder =
      playerActor.pos.x < ROAD_LEFT_X + 12 || playerActor.pos.x > ROAD_RIGHT_X - 12;
    if (onShoulder && this.state.speedMph > CRUISE_SPEED_MPH) {
      this.state.speedMph = Math.max(CRUISE_SPEED_MPH, this.state.speedMph - 75 * dtSec);
    }
    player.speedMph = this.state.speedMph;
    this.audio.setSpeedMph(this.state.speedMph);

    // Steering & oil-slick fishtail recovery
    if (player.spinTimerSec > 0) {
      player.spinTimerSec = Math.max(0, player.spinTimerSec - dtSec);
      const wobble = Math.sin(player.spinTimerSec * 22) * 260 * player.spinDir;
      player.lateralVel +=
        (wobble + controls.steerX * 140 - player.lateralVel) * Math.min(1, dtSec * 8);
      player.leanAngle = Math.sin(player.spinTimerSec * 20) * 0.42 * player.spinDir;
      playerActor.rotation = player.leanAngle;
      if (player.spinTimerSec <= 0) {
        player.isSpinningOut = false;
        player.spinReason = "none";
      }
    } else {
      const targetLatVel = controls.steerX * PLAYER_STEER_MAX_VEL;
      if (Math.abs(controls.steerX) > 0.01) {
        const diff = targetLatVel - player.lateralVel;
        const maxDelta = PLAYER_LATERAL_ACCEL * dtSec;
        player.lateralVel += Math.max(-maxDelta, Math.min(maxDelta, diff));
      } else {
        player.lateralVel *= Math.exp(-PLAYER_LATERAL_FRICTION * dtSec);
        if (Math.abs(player.lateralVel) < 4) {
          player.lateralVel = 0;
        }
      }
      // Subtle responsive body lean into turns (tracked in signed radians to avoid Excalibur's [0, 2π) canonical wrap)
      const targetRot = Math.max(-0.22, Math.min(0.22, player.lateralVel / 2200));
      player.leanAngle += (targetRot - player.leanAngle) * Math.min(1, dtSec * 14);
      playerActor.rotation = player.leanAngle;
    }

    playerActor.pos.x += player.lateralVel * dtSec;

    // Guardrail clamping & metal-scrape bounce
    if (playerActor.pos.x < PLAYER_MIN_X) {
      const impact = Math.abs(player.lateralVel);
      playerActor.pos.x = PLAYER_MIN_X;
      player.lateralVel = Math.max(120, impact * 0.45);
      if (impact > 180) {
        this.onGuardrailScrape(playerActor.pos.x - 16, playerActor.pos.y);
      }
    } else if (playerActor.pos.x > PLAYER_MAX_X) {
      const impact = Math.abs(player.lateralVel);
      playerActor.pos.x = PLAYER_MAX_X;
      player.lateralVel = -Math.max(120, impact * 0.45);
      if (impact > 180) {
        this.onGuardrailScrape(playerActor.pos.x + 16, playerActor.pos.y);
      }
    }

    // Dynamic vertical position communicates acceleration & braking momentum
    const speedRatio =
      (this.state.speedMph - MIN_SPEED_MPH) / Math.max(1, MAX_SPEED_MPH - MIN_SPEED_MPH);
    const targetY =
      speedRatio >= 0.4
        ? PLAYER_BASE_Y + ((speedRatio - 0.4) / 0.6) * (PLAYER_FAST_Y - PLAYER_BASE_Y)
        : PLAYER_BASE_Y + ((0.4 - speedRatio) / 0.4) * (PLAYER_BRAKE_Y - PLAYER_BASE_Y);
    playerActor.pos.y += (targetY - playerActor.pos.y) * Math.min(1, dtSec * 6);

    // Tire skid marks when braking hard, spinning, or carving sharply
    this.skidAccumSec += dtSec;
    if (
      this.skidAccumSec >= SKID_MARK_INTERVAL_SEC &&
      (this.state.playerBraking || player.spinTimerSec > 0 || Math.abs(player.lateralVel) > 380)
    ) {
      this.skidAccumSec = 0;
      this.pools.particles.spawnSkidMark(playerActor.pos.x - 12, playerActor.pos.y + 30);
      this.pools.particles.spawnSkidMark(playerActor.pos.x + 12, playerActor.pos.y + 30);
    }

    // Swap player graphic only when roof-rocket pod or brake lights change
    const hasRockets = this.state.activeGadget === "roof_rockets" && this.state.gadgetAmmo > 0;
    const nextSpriteState = (hasRockets ? 2 : 0) | (this.state.playerBraking ? 1 : 0);
    if (nextSpriteState !== this.lastSpriteState) {
      this.lastSpriteState = nextSpriteState;
      playerActor.graphics.use(getPlayerVehicleGraphic(hasRockets, this.state.playerBraking));
    }

    // Invulnerability blink feedback
    playerActor.graphics.opacity =
      player.invulnTimerSec > 0 && Math.floor(player.invulnTimerSec * 16) % 2 === 0 ? 0.52 : 1;

    // Forward Twin Machine Guns (Xbox RB / Mouse Left Click)
    if (!guardActive && controls.fireGuns && player.fireCooldownSec <= 0) {
      this.fireMachineGuns(playerActor.pos.x, playerActor.pos.y);
      player.fireCooldownSec = MG_FIRE_COOLDOWN_SEC;
    }

    // Rear / Heavy Gadget Deployment (Xbox A / Mouse Right Click / E)
    if (!guardActive && controls.deployGadget) {
      this.deployActiveGadget(playerActor.pos.x, playerActor.pos.y);
    }

    // Keep state HP synced with player vehicle component
    this.state.playerHp = player.hp;
    this.state.playerMaxHp = player.maxHp;
  }

  fireMachineGuns(x: number, y: number): void {
    const muzzleY = y - 44;
    for (const offsetX of MG_OFFSETS) {
      this.pools.spawnProjectile({
        x: x + offsetX,
        y: muzzleY,
        vx: 0,
        vy: -MG_BULLET_SPEED,
        kind: "mg",
        faction: "player",
        damage: MG_BULLET_DAMAGE,
        radius: 6,
        lifetimeSec: MG_BULLET_LIFETIME_SEC,
      });
      this.pools.spawnFlash(x + offsetX, muzzleY + 4, 7, "#fef08a", 0.055);
    }
    this.audio.playMachineGun();
    this.input.rumble?.({ durationMs: 28, weakMagnitude: 0.14, strongMagnitude: 0.04 });
  }

  deployActiveGadget(x: number, y: number): boolean {
    const used = this.state.consumeGadgetCharge();
    if (!used) {
      return false;
    }

    if (used === "smoke_screen") {
      this.pools.spawnHazard({
        kind: "smoke_cloud",
        x,
        y: y + 54,
        radius: 52,
        lifetimeSec: 2.6,
      });
      this.pools.particles.spawnBurst(x, y + 48, 8, "#e2e8f0", 110, 7, 0.45);
      this.audio.playSmokeDeploy();
      this.input.rumble?.({ durationMs: 70, weakMagnitude: 0.25, strongMagnitude: 0.12 });
      return true;
    }

    if (used === "oil_slick") {
      this.pools.spawnHazard({
        kind: "player_oil",
        x,
        y: y + 54,
        radius: 34,
        lifetimeSec: 4.5,
      });
      this.pools.particles.spawnBurst(x, y + 48, 6, "#c084fc", 95, 4, 0.3);
      this.audio.playOilDeploy();
      this.input.rumble?.({ durationMs: 65, weakMagnitude: 0.22, strongMagnitude: 0.14 });
      return true;
    }

    // roof_rockets: twin forward heavy missiles!
    for (const offsetX of ROCKET_OFFSETS) {
      this.pools.spawnProjectile({
        x: x + offsetX,
        y: y - 42,
        vx: 0,
        vy: -ROCKET_SPEED,
        kind: "rocket",
        faction: "player",
        damage: ROCKET_DAMAGE,
        radius: 10,
        lifetimeSec: ROCKET_LIFETIME_SEC,
        blastRadius: ROCKET_BLAST_RADIUS,
      });
      this.pools.spawnFlash(x + offsetX, y - 34, 12, "#fb923c", 0.1);
    }
    this.pools.particles.spawnBurst(x, y - 24, 8, "#f97316", 150, 4.5, 0.28);
    this.audio.playRocketLaunch();
    this.state.triggerScreenShake(4, 0.14);
    this.input.rumble?.({ durationMs: 110, weakMagnitude: 0.45, strongMagnitude: 0.35 });
    return true;
  }

  private completeDocking(playerActor: Actor, vanActor: Actor | null): void {
    const player = playerActor.get(VehicleComponent);
    const van = vanActor?.get(VehicleComponent);
    const gadget = van?.vanGadget ?? this.state.pickNextVanGadget();
    const spec = GADGET_SPECS[gadget];

    this.state.isDocking = false;
    this.state.dockingTimerSec = 0;
    this.state.playerBraking = false;
    player.lateralVel = 0;
    this.state.vansDocked += 1;
    this.state.equipGadget(gadget);
    const repaired = player.heal(VAN_REPAIR_HP);
    player.invulnTimerSec = 1.6;
    this.state.playerHp = player.hp;
    this.state.addScore(VAN_DOCK_SCORE, false);
    this.state.dockingFlashAlpha = 0.5;
    this.state.speedMph = Math.min(MAX_SPEED_MPH, VAN_CRUISE_SPEED_MPH + 32);

    if (vanActor && van) {
      van.vanDocked = true;
      van.vanLeaving = true;
      const closedGraphic = getWeaponsVanGraphic(false);
      if (vanActor.graphics.current !== closedGraphic) {
        vanActor.graphics.use(closedGraphic);
      }
      playerActor.pos.y = Math.min(PLAYER_BASE_Y, vanActor.pos.y + 128);
    }
    playerActor.graphics.opacity = 1;
    this.lastSpriteState = -1;

    this.state.showBanner(`${spec.label} EQUIPPED!`, spec.accentHex, 2.4);
    const dockCallout =
      repaired > 0 ? `${spec.shortLabel} +${String(repaired)} HULL` : `${spec.shortLabel} READY`;
    this.pools.spawnFloatingText(
      playerActor.pos.x,
      playerActor.pos.y - 46,
      dockCallout,
      "#4ade80",
      22,
      1.15,
    );
    this.pools.spawnShockwaveRing(playerActor.pos.x, playerActor.pos.y, 76, "#4ade80", 0.35, 4);
    this.audio.playVanDock();
    this.input.rumble?.({ durationMs: 160, weakMagnitude: 0.4, strongMagnitude: 0.45 });
  }

  private onGuardrailScrape(sparkX: number, sparkY: number): void {
    this.pools.particles.spawnBurst(sparkX, sparkY, 6, "#facc15", 170, 3, 0.24);
    this.audio.playRamImpact();
    this.state.triggerScreenShake(3, 0.1);
    this.input.rumble?.({ durationMs: 65, weakMagnitude: 0.3, strongMagnitude: 0.2 });
  }
}
