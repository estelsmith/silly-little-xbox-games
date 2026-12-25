import { GRID_X, GRID_Z, VOXEL_SIZE, WORLD_SIZE_X, WORLD_SIZE_Z } from "./constants.ts";
import type { TeardownSimulation } from "./simulation.ts";
import { VoxelMaterial, type BuildingFootprint } from "./types.ts";
import { PaletteId, type VoxelWorld } from "./voxelWorld.ts";

export const BLUEPRINT_MAP_SIZE = 520;

export interface MapPoint {
  readonly x: number;
  readonly y: number;
}

export type BlueprintCellKind =
  | "empty"
  | "asphalt"
  | "stripe"
  | "water"
  | "wall"
  | "glass"
  | "steel"
  | "foliage"
  | "breach"
  | "upper-wall";

const MAP_PADDING = 18;

const COLOR_BG = "#0B1726";
const COLOR_GRID_MINOR = "rgba(96, 165, 250, 0.08)";
const COLOR_GRID_MAJOR = "rgba(96, 165, 250, 0.2)";
const COLOR_ASPHALT = "rgba(30, 50, 74, 0.55)";
const COLOR_STRIPE = "rgba(245, 210, 27, 0.35)";
const COLOR_WATER = "#113A56";
const COLOR_WATER_LINE = "rgba(56, 189, 248, 0.25)";
const COLOR_FOOTPRINT_FILL = "rgba(22, 46, 74, 0.52)";
const COLOR_WALL = "#8FB8DE";
const COLOR_WALL_CONCRETE = "#CFE2F3";
const COLOR_GLASS = "#38BDF8";
const COLOR_STEEL = "#CBD5E1";
const COLOR_FOLIAGE = "rgba(52, 132, 86, 0.65)";
const COLOR_BREACH = "rgba(245, 158, 11, 0.72)";
const COLOR_UPPER_WALL = "rgba(186, 230, 253, 0.32)";
const COLOR_PLANK = "#D4A373";
const COLOR_SPRAY = "#F5D21B";
const COLOR_ALARM_WIRE = "#E63946";
const COLOR_REQUIRED = "#F5C518";
const COLOR_OPTIONAL = "#F8FAFC";
const COLOR_ESCAPE = "#2EC4B6";
const COLOR_PROPANE = "#F97316";
const COLOR_PLAYER = "#38BDF8";

export function worldToMapPoint(
  worldX: number,
  worldZ: number,
  mapSize = BLUEPRINT_MAP_SIZE,
): MapPoint {
  const inner = Math.max(1, mapSize - MAP_PADDING * 2);
  const nx = Math.max(0, Math.min(1, worldX / WORLD_SIZE_X));
  const nz = Math.max(0, Math.min(1, worldZ / WORLD_SIZE_Z));
  return {
    x: MAP_PADDING + nx * inner,
    y: MAP_PADDING + nz * inner,
  };
}

function isOnBuildingPerimeter(
  gx: number,
  gz: number,
  footprints: readonly BuildingFootprint[],
): boolean {
  for (const fp of footprints) {
    const minGx = Math.round(fp.minX / VOXEL_SIZE);
    const maxGx = Math.round(fp.maxX / VOXEL_SIZE) - 1;
    const minGz = Math.round(fp.minZ / VOXEL_SIZE);
    const maxGz = Math.round(fp.maxZ / VOXEL_SIZE) - 1;
    if (gx < minGx || gx > maxGx || gz < minGz || gz > maxGz) {
      continue;
    }
    if (gx === minGx || gx === maxGx || gz === minGz || gz === maxGz) {
      return true;
    }
  }
  return false;
}

export function classifyBlueprintCell(
  world: VoxelWorld,
  gx: number,
  gz: number,
  footprints: readonly BuildingFootprint[],
): BlueprintCellKind {
  const groundMat = world.getMaterial(gx, 0, gz);
  const m1 = world.getMaterial(gx, 1, gz);
  const m2 = world.getMaterial(gx, 2, gz);

  if (m1 === VoxelMaterial.Steel || m2 === VoxelMaterial.Steel) {
    return "steel";
  }
  if (m1 === VoxelMaterial.Glass || m2 === VoxelMaterial.Glass) {
    return "glass";
  }
  if (
    (m1 !== VoxelMaterial.Air && m1 !== VoxelMaterial.Water && m1 !== VoxelMaterial.Ground) ||
    (m2 !== VoxelMaterial.Air && m2 !== VoxelMaterial.Water && m2 !== VoxelMaterial.Ground)
  ) {
    if (m1 === VoxelMaterial.Foliage || m2 === VoxelMaterial.Foliage) {
      return "foliage";
    }
    return "wall";
  }

  if (groundMat === VoxelMaterial.Water) {
    return "water";
  }

  if (isOnBuildingPerimeter(gx, gz, footprints)) {
    return "breach";
  }

  // Upper floor walls (e.g., Villa Gordon 2nd story gy 7..8)
  const m7 = world.getMaterial(gx, 7, gz);
  const m8 = world.getMaterial(gx, 8, gz);
  if (
    (m7 !== VoxelMaterial.Air && m7 !== VoxelMaterial.Water) ||
    (m8 !== VoxelMaterial.Air && m8 !== VoxelMaterial.Water)
  ) {
    return "upper-wall";
  }

  const pal = world.getPaletteId(gx, 0, gz);
  if (pal === PaletteId.YardStripe) {
    return "stripe";
  }
  if (pal === PaletteId.AsphaltDark || pal === PaletteId.AsphaltWet) {
    return "asphalt";
  }
  return "empty";
}

function drawGrid(ctx: CanvasRenderingContext2D, size: number): void {
  const inner = size - MAP_PADDING * 2;
  const step = inner / 12;

  ctx.save();
  ctx.lineWidth = 1;
  for (let i = 0; i <= 12; i += 1) {
    const pos = MAP_PADDING + i * step;
    ctx.strokeStyle = i % 3 === 0 ? COLOR_GRID_MAJOR : COLOR_GRID_MINOR;

    ctx.beginPath();
    ctx.moveTo(pos, MAP_PADDING);
    ctx.lineTo(pos, size - MAP_PADDING);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(MAP_PADDING, pos);
    ctx.lineTo(size - MAP_PADDING, pos);
    ctx.stroke();
  }

  // Outer blueprint technical border
  ctx.strokeStyle = "rgba(147, 197, 253, 0.45)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(MAP_PADDING, MAP_PADDING, inner, inner);
  ctx.restore();
}

function drawVoxelLayer(
  ctx: CanvasRenderingContext2D,
  sim: TeardownSimulation,
  size: number,
): void {
  const inner = size - MAP_PADDING * 2;
  const cellW = inner / GRID_X;
  const cellH = inner / GRID_Z;

  // 1. Subtle architectural interior fills for footprints
  ctx.save();
  for (const fp of sim.buildingFootprints) {
    const tl = worldToMapPoint(fp.minX, fp.minZ, size);
    const br = worldToMapPoint(fp.maxX, fp.maxZ, size);
    ctx.fillStyle = COLOR_FOOTPRINT_FILL;
    ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
  }
  ctx.restore();

  // 2. Live voxel grid pass showing real intact walls, glass, steel, water, and carved breaches
  for (let gz = 0; gz < GRID_Z; gz += 1) {
    const py = MAP_PADDING + gz * cellH;
    for (let gx = 0; gx < GRID_X; gx += 1) {
      const kind = classifyBlueprintCell(sim.world, gx, gz, sim.buildingFootprints);
      if (kind === "empty") {
        continue;
      }
      const px = MAP_PADDING + gx * cellW;
      switch (kind) {
        case "asphalt":
          ctx.fillStyle = COLOR_ASPHALT;
          ctx.fillRect(px, py, cellW + 0.35, cellH + 0.35);
          break;
        case "stripe":
          ctx.fillStyle = COLOR_STRIPE;
          ctx.fillRect(px, py, cellW + 0.35, cellH + 0.35);
          break;
        case "water":
          ctx.fillStyle = COLOR_WATER;
          ctx.fillRect(px, py, cellW + 0.35, cellH + 0.35);
          if ((gx + gz) % 3 === 0) {
            ctx.fillStyle = COLOR_WATER_LINE;
            ctx.fillRect(px + 1, py + cellH * 0.45, cellW - 2, 1.2);
          }
          break;
        case "wall": {
          const mat = sim.world.getMaterial(gx, 1, gz);
          ctx.fillStyle = mat === VoxelMaterial.Concrete ? COLOR_WALL_CONCRETE : COLOR_WALL;
          ctx.fillRect(px, py, cellW + 0.3, cellH + 0.3);
          break;
        }
        case "glass":
          ctx.fillStyle = COLOR_GLASS;
          ctx.fillRect(px, py, cellW + 0.3, cellH + 0.3);
          break;
        case "steel":
          ctx.fillStyle = COLOR_STEEL;
          ctx.fillRect(px, py, cellW + 0.3, cellH + 0.3);
          break;
        case "foliage":
          ctx.fillStyle = COLOR_FOLIAGE;
          ctx.fillRect(px, py, cellW + 0.3, cellH + 0.3);
          break;
        case "breach":
          // Open doorway or player-blasted breach through a building wall
          ctx.fillStyle = COLOR_BREACH;
          ctx.fillRect(px + cellW * 0.18, py + cellH * 0.18, cellW * 0.64, cellH * 0.64);
          break;
        case "upper-wall":
          ctx.fillStyle = COLOR_UPPER_WALL;
          ctx.fillRect(px, py, cellW + 0.25, cellH + 0.25);
          break;
      }
    }
  }

  // 3. Building name stamps
  ctx.save();
  ctx.font = "800 10px 'Bahnschrift', 'Segoe UI', system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(219, 234, 254, 0.72)";
  for (const fp of sim.buildingFootprints) {
    const cx = (fp.minX + fp.maxX) * 0.5;
    const cz = (fp.minZ + fp.maxZ) * 0.5;
    const pt = worldToMapPoint(cx, cz, size);
    ctx.fillText(fp.label, pt.x, pt.y);
  }
  ctx.restore();
}

function drawPlanksAndSpray(
  ctx: CanvasRenderingContext2D,
  sim: TeardownSimulation,
  size: number,
): void {
  // Spray paint trail marks
  if (sim.sprayMarks.length > 0) {
    ctx.save();
    ctx.fillStyle = COLOR_SPRAY;
    for (const mark of sim.sprayMarks) {
      const pt = worldToMapPoint(mark.pos.x, mark.pos.z, size);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, mark.isArrow ? 2.8 : 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Placed wooden planks
  if (sim.planks.length > 0) {
    ctx.save();
    ctx.lineCap = "round";
    for (const plank of sim.planks) {
      const a = worldToMapPoint(plank.start.x, plank.start.z, size);
      const b = worldToMapPoint(plank.end.x, plank.end.z, size);
      ctx.strokeStyle = "#0F172A";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      ctx.strokeStyle = COLOR_PLANK;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawEscapeZone(
  ctx: CanvasRenderingContext2D,
  sim: TeardownSimulation,
  size: number,
): void {
  const inner = size - MAP_PADDING * 2;
  const center = worldToMapPoint(sim.mission.escapeZonePos.x, sim.mission.escapeZonePos.z, size);
  const radiusPx = Math.max(12, (sim.mission.escapeZoneRadius / WORLD_SIZE_X) * inner);
  const ready = sim.targets.every((t) => !t.required || t.collected);

  ctx.save();
  ctx.fillStyle = ready ? "rgba(46, 196, 182, 0.28)" : "rgba(46, 196, 182, 0.14)";
  ctx.beginPath();
  ctx.arc(center.x, center.y, radiusPx, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = COLOR_ESCAPE;
  ctx.lineWidth = ready ? 2.5 : 1.75;
  ctx.setLineDash(ready ? [] : [5, 4]);
  ctx.beginPath();
  ctx.arc(center.x, center.y, radiusPx, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = "900 9.5px 'Bahnschrift', 'Segoe UI', system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#CCFBF1";
  ctx.fillText("VAN", center.x, center.y);
  ctx.restore();
}

function drawVehiclesAndPropane(
  ctx: CanvasRenderingContext2D,
  sim: TeardownSimulation,
  size: number,
): void {
  const inner = size - MAP_PADDING * 2;
  const scale = inner / WORLD_SIZE_X;

  // Unexploded propane tanks
  ctx.save();
  for (const tank of sim.propaneTanks) {
    if (tank.exploded) continue;
    const pt = worldToMapPoint(tank.x, tank.z, size);
    ctx.fillStyle = COLOR_PROPANE;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#0F172A";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();

  // Vehicles
  for (const vehicle of sim.vehicles) {
    const pt = worldToMapPoint(vehicle.x, vehicle.z, size);
    const w = Math.max(9, vehicle.halfWidth * 2 * scale);
    const h = Math.max(15, vehicle.halfLength * 2 * scale);
    const angle = Math.atan2(Math.cos(vehicle.yaw), Math.sin(vehicle.yaw)) - Math.PI / 2;

    ctx.save();
    ctx.translate(pt.x, pt.y);
    ctx.rotate(angle);

    ctx.fillStyle = vehicle.kind === "dump-truck" ? "#F5C518" : "#EF4444";
    ctx.strokeStyle = vehicle.occupant ? "#FFFFFF" : "#0F172A";
    ctx.lineWidth = vehicle.occupant ? 2 : 1.3;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeRect(-w / 2, -h / 2, w, h);

    // Front windshield/cab indicator
    ctx.fillStyle = "#0F172A";
    ctx.fillRect(-w * 0.34, h * 0.14, w * 0.68, h * 0.24);
    ctx.restore();
  }
}

function drawTargetsAndAlarms(
  ctx: CanvasRenderingContext2D,
  sim: TeardownSimulation,
  size: number,
): void {
  // 1. Alarm wires first so target icons stay on top
  ctx.save();
  ctx.strokeStyle = COLOR_ALARM_WIRE;
  ctx.lineWidth = 1.6;
  ctx.setLineDash([4, 3]);
  for (const target of sim.targets) {
    if (target.collected || !target.alarmWired || !target.alarmBoxPos) {
      continue;
    }
    const tPt = worldToMapPoint(target.pos.x, target.pos.z, size);
    const aPt = worldToMapPoint(target.alarmBoxPos.x, target.alarmBoxPos.z, size);
    ctx.beginPath();
    ctx.moveTo(tPt.x, tPt.y);
    ctx.lineTo(aPt.x, aPt.y);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Alarm boxes
  for (const target of sim.targets) {
    if (target.collected || !target.alarmWired || !target.alarmBoxPos) {
      continue;
    }
    const aPt = worldToMapPoint(target.alarmBoxPos.x, target.alarmBoxPos.z, size);
    ctx.fillStyle = COLOR_ALARM_WIRE;
    ctx.fillRect(aPt.x - 3.5, aPt.y - 3.5, 7, 7);
    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 1;
    ctx.strokeRect(aPt.x - 3.5, aPt.y - 3.5, 7, 7);
  }
  ctx.restore();

  // 2. Heist targets (Required = Yellow Diamond, Optional = White Circle)
  for (const target of sim.targets) {
    const pt = worldToMapPoint(target.pos.x, target.pos.z, size);
    ctx.save();
    if (target.collected) {
      ctx.strokeStyle = "rgba(148, 163, 184, 0.55)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      continue;
    }

    if (target.required) {
      ctx.translate(pt.x, pt.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = COLOR_REQUIRED;
      ctx.strokeStyle = "#0B1726";
      ctx.lineWidth = 2;
      ctx.fillRect(-6, -6, 12, 12);
      ctx.strokeRect(-6, -6, 12, 12);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(-2, -2, 4, 4);
    } else {
      ctx.fillStyle = COLOR_OPTIONAL;
      ctx.strokeStyle = "#0B1726";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    if (target.pos.y > 3.5) {
      ctx.save();
      ctx.font = "900 8.5px 'Bahnschrift', 'Segoe UI', system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillStyle = "#FEF08A";
      ctx.fillText("2F", pt.x, pt.y - 8);
      ctx.restore();
    }
  }
}

function drawPlayerArrow(
  ctx: CanvasRenderingContext2D,
  sim: TeardownSimulation,
  size: number,
): void {
  const pt = worldToMapPoint(sim.player.x, sim.player.z, size);
  const headingAngle = Math.atan2(Math.cos(sim.player.yaw), Math.sin(sim.player.yaw));

  ctx.save();
  ctx.translate(pt.x, pt.y);
  ctx.rotate(headingAngle);

  // Subtle view cone
  ctx.fillStyle = "rgba(56, 189, 248, 0.2)";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, 26, -0.42, 0.42);
  ctx.closePath();
  ctx.fill();

  // Sharp directional chevron
  ctx.fillStyle = COLOR_PLAYER;
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(10, 0);
  ctx.lineTo(-7, -6.5);
  ctx.lineTo(-3.5, 0);
  ctx.lineTo(-7, 6.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawCompassAndScale(ctx: CanvasRenderingContext2D, size: number): void {
  ctx.save();
  ctx.font = "900 11px 'Bahnschrift', 'Segoe UI', system-ui, sans-serif";
  ctx.fillStyle = "rgba(186, 230, 253, 0.85)";
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillText("N ▲", size - MAP_PADDING - 6, MAP_PADDING + 6);

  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.font = "700 10px 'Bahnschrift', 'Segoe UI', system-ui, sans-serif";
  ctx.fillStyle = "rgba(147, 197, 253, 0.72)";
  ctx.fillText("GRID 54m × 54m • LIVE VOXEL SCAN", MAP_PADDING + 6, size - MAP_PADDING - 5);
  ctx.restore();
}

export function renderBlueprintMap(
  ctx: CanvasRenderingContext2D,
  sim: TeardownSimulation,
  size = BLUEPRINT_MAP_SIZE,
): void {
  ctx.save();
  ctx.fillStyle = COLOR_BG;
  ctx.fillRect(0, 0, size, size);

  drawGrid(ctx, size);
  drawVoxelLayer(ctx, sim, size);
  drawEscapeZone(ctx, sim, size);
  drawPlanksAndSpray(ctx, sim, size);
  drawVehiclesAndPropane(ctx, sim, size);
  drawTargetsAndAlarms(ctx, sim, size);
  drawPlayerArrow(ctx, sim, size);
  drawCompassAndScale(ctx, size);
  ctx.restore();
}

function computeRenderSignature(sim: TeardownSimulation): string {
  const px = Math.round(sim.player.x * 4);
  const pz = Math.round(sim.player.z * 4);
  const pyaw = Math.round(sim.player.yaw * 10);
  const targetMask = sim.targets.map((t) => (t.collected ? "1" : "0")).join("");
  const vehSig = sim.vehicles
    .map(
      (v) =>
        `${String(Math.round(v.x * 2))},${String(Math.round(v.z * 2))},${String(Math.round(v.yaw * 10))},${v.occupant ? "1" : "0"}`,
    )
    .join(";");
  const propaneSig = sim.propaneTanks
    .map((p) =>
      p.exploded ? "x" : `${String(Math.round(p.x * 2))},${String(Math.round(p.z * 2))}`,
    )
    .join(";");
  const lastPlankId = sim.planks.length > 0 ? (sim.planks[sim.planks.length - 1]?.id ?? 0) : 0;
  const lastSprayId =
    sim.sprayMarks.length > 0 ? (sim.sprayMarks[sim.sprayMarks.length - 1]?.id ?? 0) : 0;
  return [
    sim.missionId,
    sim.worldRevision,
    sim.demolishedVoxels,
    sim.planks.length,
    lastPlankId,
    sim.sprayMarks.length,
    lastSprayId,
    px,
    pz,
    pyaw,
    targetMask,
    vehSig,
    propaneSig,
  ].join("|");
}

export class BlueprintMapRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly size: number;
  private lastSignature = "";

  constructor(doc: Document, size = BLUEPRINT_MAP_SIZE) {
    this.size = size;
    const canvas = doc.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    canvas.dataset["mapCanvas"] = "true";
    this.canvas = canvas;
  }

  invalidate(): void {
    this.lastSignature = "";
  }

  render(sim: TeardownSimulation, force = false): boolean {
    const sig = computeRenderSignature(sim);
    if (!force && sig === this.lastSignature) {
      return false;
    }
    const ctx = typeof this.canvas.getContext === "function" ? this.canvas.getContext("2d") : null;
    if (!ctx) {
      return false;
    }
    this.lastSignature = sig;
    renderBlueprintMap(ctx, sim, this.size);
    return true;
  }

  dispose(): void {
    this.lastSignature = "";
    this.canvas.width = 0;
    this.canvas.height = 0;
  }
}
