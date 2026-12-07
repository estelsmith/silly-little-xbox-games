import { System, SystemType, type Query, type World } from "excalibur";
import type { HighwayAudioEngine } from "../audio/highwayAudio.ts";
import { isLiveActor } from "../components/poolableComponent.ts";
import { VehicleComponent } from "../components/vehicleComponent.ts";
import {
  ALL_CIVILIAN_ARCHETYPES,
  LANE_CENTERS,
  LANE_COUNT,
  METERS_PER_PIXEL,
  SPEED_MPH_TO_PX_PER_SEC,
  VAN_ANNOUNCEMENT_SEC,
  VAN_INTERVAL_METERS,
  getSectorTheme,
  type CivilianArchetype,
  type EnemyArchetype,
} from "../config.ts";
import type { HighwayEntityPools } from "../scene/entityPools.ts";
import { computeSectorForDistance, type HighwayMatchState } from "../state/matchState.ts";

export function pickEnemyArchetypeForSector(sector: number, roll = Math.random()): EnemyArchetype {
  if (sector <= 1) {
    return roll < 0.72 ? "switcher" : "enforcer";
  }
  if (sector === 2) {
    if (roll < 0.44) return "switcher";
    if (roll < 0.72) return "tire_slasher";
    return "enforcer";
  }
  if (roll < 0.32) return "switcher";
  if (roll < 0.58) return "tire_slasher";
  if (roll < 0.82) return "enforcer";
  return "road_lord";
}

export function pickCivilianArchetype(roll = Math.random()): CivilianArchetype {
  const idx = Math.floor(roll * ALL_CIVILIAN_ARCHETYPES.length) % ALL_CIVILIAN_ARCHETYPES.length;
  return ALL_CIVILIAN_ARCHETYPES[idx] ?? "sedan_blue";
}

export class TrafficSpawnSystem extends System {
  override readonly systemType = SystemType.Update;
  private readonly vehicleQuery: Query<typeof VehicleComponent>;

  private civilianCooldownSec = 0.7;
  private enemyCooldownSec = 1.65;
  private hazardCooldownSec = 4.2;
  private vanPendingSpawn = false;

  constructor(
    world: World,
    private readonly state: HighwayMatchState,
    private readonly audio: HighwayAudioEngine,
    private readonly pools: HighwayEntityPools,
  ) {
    super();
    this.vehicleQuery = world.query([VehicleComponent]);
  }

  reset(): void {
    this.civilianCooldownSec = 0.7;
    this.enemyCooldownSec = 1.65;
    this.hazardCooldownSec = 4.2;
    this.vanPendingSpawn = false;
  }

  override onUpdate(elapsedMs: number): void {
    if (!this.state.shouldUpdateSim()) {
      return;
    }
    const dtSec = Math.min(0.05, Math.max(0, elapsedMs / 1000));
    const scrollPx = this.state.speedMph * SPEED_MPH_TO_PX_PER_SEC * dtSec;
    this.state.roadScrollY += scrollPx;
    this.state.distanceMeters += scrollPx * METERS_PER_PIXEL;
    if (this.state.distanceMeters > this.state.bestDistanceMeters) {
      this.state.bestDistanceMeters = Math.floor(this.state.distanceMeters);
    }

    // Distance trickle score rewards high-speed driving
    if (scrollPx > 0 && !this.state.isDocking) {
      const distPoints = scrollPx * 0.015;
      if (distPoints >= 0.05) {
        this.state.score += Math.floor(distPoints);
        if (this.state.score > this.state.bestScore) {
          this.state.bestScore = this.state.score;
        }
      }
    }

    // Sector progression every SECTOR_DISTANCE_METERS
    const nextSector = computeSectorForDistance(this.state.distanceMeters);
    if (nextSector > this.state.sector) {
      this.state.sector = nextSector;
      const theme = getSectorTheme(nextSector);
      this.state.showBanner(`SECTOR ${String(nextSector)} · ${theme.name}`, theme.accentHex, 2.8);
      this.audio.playVanAlert();
    }

    // Count active vehicles & track occupied lanes near top spawn band
    let activeEnemies = 0;
    let activeCivilians = 0;
    let vanLive = false;
    const occupiedTopLanes = new Set<number>();

    for (const entity of this.vehicleQuery.entities) {
      if (!isLiveActor(entity)) continue;
      const v = entity.get(VehicleComponent);
      if (v.kind === "enemy") {
        activeEnemies += 1;
      } else if (v.kind === "civilian") {
        activeCivilians += 1;
      } else if (v.kind === "weapons_van") {
        vanLive = true;
      }
      if (v.kind !== "player" && entity.pos.y < 180) {
        occupiedTopLanes.add(v.laneIndex);
      }
    }
    this.state.vanActive = vanLive;

    // Weapons Van announcement & spawn cadence
    if (
      !vanLive &&
      !this.vanPendingSpawn &&
      this.state.distanceMeters >= this.state.nextVanDistanceMeters
    ) {
      this.state.vanLaneIndex = Math.random() < 0.5 ? 1 : 2;
      this.state.vanApproachTimerSec = VAN_ANNOUNCEMENT_SEC;
      this.vanPendingSpawn = true;
      this.state.showBanner("WEAPONS VAN APPROACHING — DOCK REAR RAMP", "#4ade80", 2.8);
      this.audio.playVanAlert();
    } else if (!vanLive && this.vanPendingSpawn) {
      this.state.vanApproachTimerSec = Math.max(0, this.state.vanApproachTimerSec - dtSec);
      if (this.state.vanApproachTimerSec <= 0) {
        this.vanPendingSpawn = false;
        const lane = this.state.vanLaneIndex;
        const gadget = this.state.pickNextVanGadget();
        this.pools.spawnWeaponsVan(LANE_CENTERS[lane] ?? 717.5, -150, lane, gadget);
        this.state.vanActive = true;
        this.state.nextVanDistanceMeters = this.state.distanceMeters + VAN_INTERVAL_METERS;
      }
    }

    // Civilian traffic spawning (always leave at least 1 open lane across top spawn band!)
    this.civilianCooldownSec -= dtSec;
    const maxCivilians = 4;
    if (this.civilianCooldownSec <= 0 && activeCivilians < maxCivilians) {
      const openLane = this.findSafeSpawnLane(occupiedTopLanes);
      if (openLane !== null) {
        const archetype = pickCivilianArchetype();
        this.pools.spawnCivilian(archetype, LANE_CENTERS[openLane] ?? 407.5, -90, openLane);
        occupiedTopLanes.add(openLane);
      }
      this.civilianCooldownSec =
        Math.max(0.85, 1.55 - this.state.sector * 0.1) + Math.random() * 0.45;
    }

    // Enemy pursuit spawning (scales cleanly with sector)
    this.enemyCooldownSec -= dtSec;
    const maxEnemies = Math.min(5, 2 + Math.floor(this.state.sector * 0.8));
    if (this.enemyCooldownSec <= 0 && activeEnemies < maxEnemies && !this.state.isDocking) {
      const openLane = this.findSafeSpawnLane(occupiedTopLanes);
      if (openLane !== null) {
        const archetype = pickEnemyArchetypeForSector(this.state.sector);
        // Switchers & Tire Slashers occasionally overtake from the rear like Spy Hunter!
        const spawnFromRear =
          (archetype === "switcher" || archetype === "tire_slasher") && Math.random() < 0.35;
        const spawnY = spawnFromRear ? 790 : -95;
        this.pools.spawnEnemy(archetype, LANE_CENTERS[openLane] ?? 562.5, spawnY, openLane);
        occupiedTopLanes.add(openLane);
      }
      this.enemyCooldownSec =
        Math.max(1.35, 2.75 - this.state.sector * 0.25) + Math.random() * 0.65;
    }

    // Natural highway oil slick hazards
    this.hazardCooldownSec -= dtSec;
    if (this.hazardCooldownSec <= 0) {
      const lane = Math.floor(Math.random() * LANE_COUNT);
      this.pools.spawnHazard({
        kind: "world_oil",
        x: LANE_CENTERS[lane] ?? 562.5,
        y: -70,
        radius: 30,
        lifetimeSec: 8,
      });
      this.hazardCooldownSec = Math.max(3.2, 6.2 - this.state.sector * 0.45) + Math.random() * 2.2;
    }
  }

  private findSafeSpawnLane(occupiedTopLanes: ReadonlySet<number>): number | null {
    // Never wall off all 4 lanes simultaneously
    if (occupiedTopLanes.size >= LANE_COUNT - 1) {
      return null;
    }
    const candidates: number[] = [];
    for (let lane = 0; lane < LANE_COUNT; lane += 1) {
      if (!occupiedTopLanes.has(lane)) {
        candidates.push(lane);
      }
    }
    if (candidates.length === 0) {
      return null;
    }
    return candidates[Math.floor(Math.random() * candidates.length)] ?? null;
  }
}
