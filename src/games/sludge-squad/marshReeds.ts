import type { WorldLayout } from "./types.ts";
import { MARSH_WATER_LEVEL_Y } from "./worldData.ts";

export interface ReedPlacement {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly tiltX: number;
  readonly tiltZ: number;
  readonly yaw: number;
  readonly width: number;
  readonly height: number;
}

const REEDS_PER_BOG = 26;
/** Cattails root in shallow water or on the wet rim, never on ground higher than this above it. */
const MAX_ABOVE_WATER = 0.16;
const MAX_WATER_DEPTH = 0.34;

/** Height of the standing water in a mud zone. Two OP 01 pits have their own level. */
export function mudZoneWaterLevel(zoneId: string): number {
  if (zoneId === "sludge-crater") return -0.78;
  if (zoneId === "drill-pit") return -0.32;
  return MARSH_WATER_LEVEL_Y;
}

/** Depth of the standing water over ground of height `groundY`, or 0 where it is dry. */
export function standingWaterDepth(
  zones: WorldLayout["mudZones"],
  x: number,
  z: number,
  groundY: number,
): number {
  let depth = 0;
  for (const zone of zones) {
    if (Math.hypot((x - zone.x) / zone.radiusX, (z - zone.z) / zone.radiusZ) < 1) {
      depth = Math.max(depth, mudZoneWaterLevel(zone.id) - groundY);
    }
  }
  return depth;
}

/** Places cattail clumps along the waterline of every bog in the given operation's layout. */
export function planMarshReeds(
  layout: Pick<WorldLayout, "mudZones">,
  heightAt: (x: number, z: number) => number,
  isBlocked: (x: number, z: number) => boolean,
  rng: () => number,
): ReedPlacement[] {
  const reeds: ReedPlacement[] = [];
  for (const zone of layout.mudZones) {
    const water = mudZoneWaterLevel(zone.id);
    for (let i = 0; i < REEDS_PER_BOG; i += 1) {
      for (let attempt = 0; attempt < 14; attempt += 1) {
        const angle = ((i + rng()) / REEDS_PER_BOG) * Math.PI * 2;
        const radius = 0.32 + rng() * 0.8;
        const x = zone.x + Math.cos(angle) * zone.radiusX * radius;
        const z = zone.z + Math.sin(angle) * zone.radiusZ * radius;
        const y = heightAt(x, z);
        if (y > water + MAX_ABOVE_WATER || y < water - MAX_WATER_DEPTH || isBlocked(x, z)) {
          continue;
        }
        reeds.push({
          x,
          y,
          z,
          tiltX: (rng() - 0.5) * 0.14,
          tiltZ: (rng() - 0.5) * 0.14,
          yaw: rng() * Math.PI * 2,
          width: 0.7 + rng() * 0.4,
          height: 0.52 + rng() * 0.34,
        });
        break;
      }
    }
  }
  return reeds;
}
