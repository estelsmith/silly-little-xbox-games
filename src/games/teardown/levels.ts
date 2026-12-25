import { GRID_X, GRID_Z, VOXEL_SIZE } from "./constants.ts";
import {
  VoxelMaterial,
  type BuildingFootprint,
  type BuiltMissionLayout,
  type HeistTargetState,
  type MissionDef,
  type MissionId,
  type PropaneTankState,
  type StaticDecorItem,
  type Vec3,
  type VehicleKind,
  type VehicleState,
} from "./types.ts";
import { PaletteId, type VoxelWorld } from "./voxelWorld.ts";

function cellCenter(gx: number, gy: number, gz: number): Vec3 {
  return {
    x: (gx + 0.5) * VOXEL_SIZE,
    y: gy * VOXEL_SIZE,
    z: (gz + 0.5) * VOXEL_SIZE,
  };
}

function cellMid(gx: number, gy: number, gz: number): Vec3 {
  return {
    x: (gx + 0.5) * VOXEL_SIZE,
    y: (gy + 0.5) * VOXEL_SIZE,
    z: (gz + 0.5) * VOXEL_SIZE,
  };
}

function createVehicle(
  id: string,
  kind: VehicleKind,
  gx: number,
  gz: number,
  yaw: number,
): VehicleState {
  const pos = cellCenter(gx, 1, gz);
  if (kind === "dump-truck") {
    return {
      id,
      kind,
      label: "Heavy Dump Truck",
      halfWidth: 1.35,
      halfLength: 2.7,
      height: 2.45,
      maxSpeed: 12.5,
      maxReverse: 6.5,
      accel: 12.0,
      ramHardness: 3, // Smashes Glass, Foliage, Wood, Brick, Trim
      x: pos.x,
      y: pos.y,
      z: pos.z,
      yaw,
      speed: 0,
      steerAngle: 0,
      wheelSpin: 0,
      occupant: false,
    };
  }
  return {
    id,
    kind,
    label: "Red Sports Car",
    halfWidth: 1.02,
    halfLength: 2.05,
    height: 1.45,
    maxSpeed: 18.5,
    maxReverse: 8.5,
    accel: 18.0,
    ramHardness: 2, // Smashes Glass, Foliage, Wood
    x: pos.x,
    y: pos.y,
    z: pos.z,
    yaw,
    speed: 0,
    steerAngle: 0,
    wheelSpin: 0,
    occupant: false,
  };
}

function createPropane(id: string, gx: number, gy: number, gz: number, yaw = 0): PropaneTankState {
  const pos = cellCenter(gx, gy, gz);
  return {
    id,
    x: pos.x,
    y: pos.y,
    z: pos.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw,
    carried: false,
    exploded: false,
    fuseTimer: 0,
  };
}

function createTarget(
  id: string,
  label: string,
  required: boolean,
  alarmWired: boolean,
  gx: number,
  gy: number,
  gz: number,
  alarmBoxGrid?: { readonly gx: number; readonly gy: number; readonly gz: number },
  alarmSupportGrid?: { readonly gx: number; readonly gy: number; readonly gz: number },
): HeistTargetState {
  return {
    id,
    label,
    required,
    alarmWired,
    pos: cellCenter(gx, gy, gz),
    alarmBoxPos: alarmBoxGrid ? cellMid(alarmBoxGrid.gx, alarmBoxGrid.gy, alarmBoxGrid.gz) : null,
    alarmSupportVoxel: alarmSupportGrid
      ? { x: alarmSupportGrid.gx, y: alarmSupportGrid.gy, z: alarmSupportGrid.gz }
      : null,
    collected: false,
    alarmTripped: false,
  };
}

function makeFootprint(
  label: string,
  minGx: number,
  minGz: number,
  maxGx: number,
  maxGz: number,
  colorHex: string,
): BuildingFootprint {
  return {
    label,
    minX: minGx * VOXEL_SIZE,
    minZ: minGz * VOXEL_SIZE,
    maxX: (maxGx + 1) * VOXEL_SIZE,
    maxZ: (maxGz + 1) * VOXEL_SIZE,
    colorHex,
  };
}

export const MISSIONS: readonly MissionDef[] = [
  {
    id: "lee-chemicals",
    index: 0,
    title: "Lee Chemicals",
    subtitle: "The Login Devices",
    briefing:
      "Breach the brick warehouses, carve a shortcut route, and snatch 3 alarm-wired login terminals before security closes the south gate.",
    requiredCount: 3,
    optionalCount: 1,
    spawnPos: cellCenter(36, 1, 55),
    spawnYaw: Math.PI,
    spawnPitch: 0.04,
    escapeZonePos: cellCenter(36, 1, 62),
    escapeZoneYaw: 0,
    escapeZoneRadius: 3.8,
    palette: {
      skyRgba: [0.925, 0.878, 0.753, 1],
      fogRgb: [0.9, 0.85, 0.73],
      fogDensity: 0.011,
      sunDir: { x: -0.58, y: -0.42, z: -0.69 },
      sunColor: [1.0, 0.82, 0.56],
      sunIntensity: 1.15,
      hemiSky: [0.96, 0.91, 0.79],
      hemiGround: [0.36, 0.31, 0.26],
      hemiIntensity: 0.72,
      waterColor: [0.12, 0.27, 0.38],
      hasWaterPlane: false,
      waterLevelY: 0,
    },
  },
  {
    id: "west-point-marina",
    index: 1,
    title: "West Point Marina",
    subtitle: "Dockside Smuggle",
    briefing:
      "Bridge the broken canal truss with planks, torch through the boathouse steel vault, and haul 4 harbor terminals back to the south pier van.",
    requiredCount: 4,
    optionalCount: 2,
    spawnPos: cellCenter(22, 1, 56),
    spawnYaw: Math.PI - 0.35,
    spawnPitch: 0.04,
    escapeZonePos: cellCenter(36, 1, 60),
    escapeZoneYaw: Math.PI,
    escapeZoneRadius: 3.8,
    palette: {
      skyRgba: [0.784, 0.847, 0.894, 1],
      fogRgb: [0.76, 0.82, 0.87],
      fogDensity: 0.01,
      sunDir: { x: 0.45, y: -0.62, z: -0.64 },
      sunColor: [0.92, 0.95, 1.0],
      sunIntensity: 1.0,
      hemiSky: [0.84, 0.9, 0.96],
      hemiGround: [0.28, 0.33, 0.36],
      hemiIntensity: 0.78,
      waterColor: [0.11, 0.25, 0.36],
      hasWaterPlane: true,
      waterLevelY: 0.62,
    },
  },
  {
    id: "villa-gordon",
    index: 2,
    title: "Villa Gordon",
    subtitle: "Fine Arts",
    briefing:
      "Plan a two-story heist across the sunlit concrete estate. Ramp from the red container to the cantilevered balcony and grab 5 fine-art targets.",
    requiredCount: 5,
    optionalCount: 2,
    spawnPos: cellCenter(36, 1, 55),
    spawnYaw: Math.PI,
    spawnPitch: 0.02,
    escapeZonePos: cellCenter(36, 1, 63),
    escapeZoneYaw: 0,
    escapeZoneRadius: 3.8,
    palette: {
      skyRgba: [0.918, 0.839, 0.714, 1],
      fogRgb: [0.89, 0.8, 0.67],
      fogDensity: 0.009,
      sunDir: { x: -0.68, y: -0.36, z: -0.64 },
      sunColor: [1.0, 0.77, 0.48],
      sunIntensity: 1.22,
      hemiSky: [0.98, 0.88, 0.74],
      hemiGround: [0.38, 0.32, 0.27],
      hemiIntensity: 0.74,
      waterColor: [0.16, 0.56, 0.68],
      hasWaterPlane: true,
      waterLevelY: 0.62,
    },
  },
];

export function getMissionDef(id: MissionId): MissionDef {
  switch (id) {
    case "lee-chemicals":
      return MISSIONS[0] as MissionDef;
    case "west-point-marina":
      return MISSIONS[1] as MissionDef;
    case "villa-gordon":
      return MISSIONS[2] as MissionDef;
  }
}

function addPerimeterPines(decor: StaticDecorItem[], excludeSouthGate = true): void {
  const spots: readonly (readonly [number, number])[] = [
    [2, 10],
    [2, 22],
    [2, 36],
    [2, 50],
    [2, 62],
    [69, 10],
    [69, 24],
    [69, 38],
    [69, 52],
    [69, 62],
    [12, 2],
    [26, 2],
    [44, 2],
    [58, 2],
  ];
  for (let i = 0; i < spots.length; i += 1) {
    const spot = spots[i];
    if (!spot) continue;
    const [gx, gz] = spot;
    decor.push({
      kind: "pine-tree",
      pos: cellCenter(gx, 1, gz),
      yaw: (i * 1.13) % (Math.PI * 2),
      scale: 0.9 + (i % 3) * 0.22,
    });
  }
  if (!excludeSouthGate) {
    decor.push({ kind: "pine-tree", pos: cellCenter(16, 1, 69), yaw: 0.5, scale: 1.1 });
    decor.push({ kind: "pine-tree", pos: cellCenter(55, 1, 69), yaw: 2.1, scale: 1.0 });
  }
}

function buildLeeChemicals(world: VoxelWorld): BuiltMissionLayout {
  world.clear();

  // Base terrain: grass perimeter, gravel margin, asphalt industrial yard
  world.fillBox(0, 0, 0, GRID_X - 1, 0, GRID_Z - 1, VoxelMaterial.Ground, PaletteId.Grass);
  world.fillBox(4, 0, 4, 67, 0, 67, VoxelMaterial.Ground, PaletteId.Gravel);
  world.fillBox(7, 0, 7, 64, 0, 66, VoxelMaterial.Ground, PaletteId.AsphaltDark);
  // Central concrete driveway apron & yellow markings
  world.fillBox(31, 0, 32, 41, 0, 67, VoxelMaterial.Ground, PaletteId.AsphaltWet);
  for (let gz = 34; gz <= 64; gz += 4) {
    world.setVoxel(36, 0, gz, VoxelMaterial.Ground, PaletteId.YardStripe);
  }

  // Low perimeter concrete/brick fence with wide south gate opening
  world.hollowBox(5, 1, 5, 66, 2, 66, VoxelMaterial.Brick, PaletteId.BrickDark, {
    roof: false,
  });
  world.fillBox(30, 1, 66, 42, 2, 66, VoxelMaterial.Air, 0);

  // 1. Main Red-Brick Warehouse (NW: gx 10..34, gz 12..30, gy 1..8)
  world.hollowBox(10, 1, 12, 34, 8, 30, VoxelMaterial.Brick, PaletteId.BrickTerracotta, {
    roof: true,
    roofMat: VoxelMaterial.Steel,
    roofPalette: PaletteId.SteelDark,
  });
  // Dark brick plinth course & trim
  world.hollowBox(10, 1, 12, 34, 1, 30, VoxelMaterial.Brick, PaletteId.BrickDark, {
    roof: false,
  });
  // Skylight glass panels in roof
  world.fillBox(15, 8, 17, 21, 8, 25, VoxelMaterial.Glass, PaletteId.GlassCyan);
  world.fillBox(25, 8, 17, 30, 8, 25, VoxelMaterial.Glass, PaletteId.GlassCyan);
  // South & East tall industrial glass windows
  world.fillBox(13, 3, 30, 17, 5, 30, VoxelMaterial.Glass, PaletteId.GlassCyan);
  world.fillBox(27, 3, 30, 31, 5, 30, VoxelMaterial.Glass, PaletteId.GlassCyan);
  world.fillBox(34, 3, 16, 34, 5, 25, VoxelMaterial.Glass, PaletteId.GlassCyan);
  // South loading bay open doorway (gx 20..24, gy 1..4)
  world.fillBox(20, 1, 30, 24, 4, 30, VoxelMaterial.Air, 0);
  // Internal timber partition & office alcove for optional cash safe
  world.fillBox(26, 1, 13, 26, 5, 22, VoxelMaterial.Wood, PaletteId.TimberDark);
  world.fillBox(27, 1, 22, 33, 5, 22, VoxelMaterial.Wood, PaletteId.TimberDark);
  world.fillBox(28, 2, 22, 31, 4, 22, VoxelMaterial.Glass, PaletteId.GlassCyan);
  // Stacked wooden crates inside warehouse
  world.fillBox(13, 1, 14, 15, 2, 16, VoxelMaterial.Wood, PaletteId.TimberWarm);
  world.fillBox(18, 1, 24, 19, 2, 26, VoxelMaterial.Wood, PaletteId.TimberWarm);

  // 2. East Chemical Depot (NE: gx 42..60, gz 14..32, gy 1..7)
  world.hollowBox(42, 1, 14, 60, 7, 32, VoxelMaterial.Brick, PaletteId.BrickTerracotta, {
    roof: true,
    roofMat: VoxelMaterial.Steel,
    roofPalette: PaletteId.SteelLight,
  });
  // Concrete reinforced base course
  world.hollowBox(42, 1, 14, 60, 2, 32, VoxelMaterial.Concrete, PaletteId.ConcreteGrey, {
    roof: false,
  });
  // West cargo doorway with destructible wooden slats
  world.fillBox(42, 1, 21, 42, 4, 25, VoxelMaterial.Wood, PaletteId.TimberWarm);
  // South depot glass windows
  world.fillBox(46, 3, 32, 50, 5, 32, VoxelMaterial.Glass, PaletteId.GlassCyan);
  world.fillBox(54, 3, 32, 57, 5, 32, VoxelMaterial.Glass, PaletteId.GlassCyan);
  // Interior storage racks
  world.fillBox(47, 1, 16, 55, 2, 17, VoxelMaterial.Wood, PaletteId.TimberDark);

  // 3. Timber Guard Shack (SW: gx 12..22, gz 38..48, gy 1..5)
  world.hollowBox(12, 1, 38, 22, 5, 48, VoxelMaterial.Wood, PaletteId.TimberDark, {
    roof: true,
    roofMat: VoxelMaterial.Trim,
    roofPalette: PaletteId.TrimSlate,
  });
  // Open doorway facing East + glass observation windows
  world.fillBox(22, 1, 42, 22, 3, 44, VoxelMaterial.Air, 0);
  world.fillBox(14, 2, 48, 20, 3, 48, VoxelMaterial.Glass, PaletteId.GlassCyan);
  world.fillBox(14, 2, 38, 20, 3, 38, VoxelMaterial.Glass, PaletteId.GlassCyan);

  // 4. Shipping Containers & Yard Crates
  // Red container (east yard)
  world.hollowBox(46, 1, 40, 56, 4, 44, VoxelMaterial.Brick, PaletteId.ContainerRed, {
    roof: true,
    roofMat: VoxelMaterial.Brick,
    roofPalette: PaletteId.ContainerRed,
  });
  world.fillBox(46, 1, 41, 46, 3, 43, VoxelMaterial.Wood, PaletteId.TimberWarm);
  // Olive container (central-west yard)
  world.hollowBox(25, 1, 35, 29, 4, 42, VoxelMaterial.Brick, PaletteId.ContainerOlive, {
    roof: true,
    roofMat: VoxelMaterial.Brick,
    roofPalette: PaletteId.ContainerOlive,
  });
  world.fillBox(26, 1, 42, 28, 3, 42, VoxelMaterial.Air, 0);

  const targets: HeistTargetState[] = [
    createTarget(
      "lc-req-1",
      "Main Bay Server",
      true,
      true,
      16,
      1,
      20,
      { gx: 11, gy: 3, gz: 20 },
      { gx: 10, gy: 3, gz: 20 },
    ),
    createTarget(
      "lc-req-2",
      "Lab Login Terminal",
      true,
      true,
      52,
      1,
      22,
      { gx: 52, gy: 3, gz: 31 },
      { gx: 52, gy: 3, gz: 32 },
    ),
    createTarget(
      "lc-req-3",
      "Security Gate Console",
      true,
      true,
      16,
      1,
      43,
      { gx: 16, gy: 3, gz: 39 },
      { gx: 16, gy: 3, gz: 38 },
    ),
    createTarget("lc-opt-1", "Office Cash Safe", false, false, 30, 1, 16),
  ];

  const vehicles: VehicleState[] = [
    createVehicle("lc-dump-truck", "dump-truck", 31, 48, Math.PI + 0.22),
    createVehicle("lc-sports-car", "sports-car", 46, 51, Math.PI),
  ];

  const propaneTanks: PropaneTankState[] = [
    createPropane("lc-prop-1", 17, 1, 32, 0.2),
    createPropane("lc-prop-2", 40, 1, 24, 1.1),
    createPropane("lc-prop-3", 24, 1, 45, 0.5),
    createPropane("lc-prop-4", 44, 1, 42, 2.0),
    createPropane("lc-prop-5", 38, 1, 18, 0.8),
  ];

  const staticDecor: StaticDecorItem[] = [
    { kind: "pylon", pos: cellCenter(8, 1, 8), yaw: 0, scale: 1.1 },
    { kind: "pylon", pos: cellCenter(63, 1, 8), yaw: 0.4, scale: 1.1 },
    { kind: "pylon", pos: cellCenter(8, 1, 62), yaw: 0.2, scale: 1.0 },
    { kind: "pylon", pos: cellCenter(63, 1, 62), yaw: 0.6, scale: 1.0 },
    { kind: "lamppost", pos: cellCenter(28, 1, 59), yaw: Math.PI / 2, scale: 1 },
    { kind: "lamppost", pos: cellCenter(42, 1, 56), yaw: -Math.PI / 2, scale: 1 },
    { kind: "lamppost", pos: cellCenter(38, 1, 34), yaw: 0, scale: 1 },
    { kind: "yard-stripe", pos: cellCenter(36, 1, 48), yaw: 0, scale: 1, width: 0.4, length: 16 },
  ];
  addPerimeterPines(staticDecor);

  const buildingFootprints: BuildingFootprint[] = [
    makeFootprint("MAIN WAREHOUSE", 10, 12, 34, 30, "#9E4322"),
    makeFootprint("CHEMICAL DEPOT", 42, 14, 60, 32, "#8B3B1E"),
    makeFootprint("GUARD SHACK", 12, 38, 22, 48, "#5B4631"),
    makeFootprint("CONTAINER RED", 46, 40, 56, 44, "#B8332A"),
    makeFootprint("CONTAINER OLIVE", 25, 35, 29, 42, "#586E42"),
  ];

  return { targets, vehicles, propaneTanks, staticDecor, buildingFootprints };
}

function buildWestPointMarina(world: VoxelWorld): BuiltMissionLayout {
  world.clear();

  // Dock concrete base with coastal grass/gravel flanks
  world.fillBox(0, 0, 0, GRID_X - 1, 0, GRID_Z - 1, VoxelMaterial.Ground, PaletteId.AsphaltWet);
  world.fillBox(0, 0, 0, 4, 0, GRID_Z - 1, VoxelMaterial.Ground, PaletteId.Grass);
  world.fillBox(67, 0, 0, GRID_X - 1, 0, GRID_Z - 1, VoxelMaterial.Ground, PaletteId.Grass);

  // Central reflective canal (gx 31..40, gz 4..67)
  world.fillBox(31, 0, 4, 40, 0, 67, VoxelMaterial.Water, PaletteId.WaterDeep);
  // Stone seawall curbs flanking the canal
  world.fillBox(30, 0, 4, 30, 0, 67, VoxelMaterial.Ground, PaletteId.StoneSeawall);
  world.fillBox(41, 0, 4, 41, 0, 67, VoxelMaterial.Ground, PaletteId.StoneSeawall);
  // Intact south pier concrete bridge (gx 30..41, gz 53..63) so escape & vehicles always connect
  world.fillBox(30, 0, 53, 41, 0, 63, VoxelMaterial.Ground, PaletteId.ConcreteGrey);

  // Broken north steel truss bridge abutments (gap gx 33..38 ideal for Plank Gun bridge!)
  world.fillBox(28, 1, 24, 32, 1, 28, VoxelMaterial.Concrete, PaletteId.StoneSeawall);
  world.fillBox(39, 1, 24, 43, 1, 28, VoxelMaterial.Concrete, PaletteId.StoneSeawall);
  // Steel truss posts on each pier
  world.fillBox(32, 2, 24, 32, 4, 24, VoxelMaterial.Steel, PaletteId.SteelDark);
  world.fillBox(32, 2, 28, 32, 4, 28, VoxelMaterial.Steel, PaletteId.SteelDark);
  world.fillBox(39, 2, 24, 39, 4, 24, VoxelMaterial.Steel, PaletteId.SteelDark);
  world.fillBox(39, 2, 28, 39, 4, 28, VoxelMaterial.Steel, PaletteId.SteelDark);

  // 1. West Timber Boatyard Warehouse (gx 8..25, gz 14..32, gy 1..7)
  world.hollowBox(8, 1, 14, 25, 7, 32, VoxelMaterial.Wood, PaletteId.TimberDark, {
    roof: true,
    roofMat: VoxelMaterial.Trim,
    roofPalette: PaletteId.TrimSlate,
  });
  world.hollowBox(8, 1, 14, 25, 2, 32, VoxelMaterial.Brick, PaletteId.BrickTerracotta, {
    roof: false,
  });
  // Wide open south boat slip doorway + canal-facing windows
  world.fillBox(15, 1, 32, 19, 4, 32, VoxelMaterial.Air, 0);
  world.fillBox(25, 3, 18, 25, 5, 28, VoxelMaterial.Glass, PaletteId.GlassCyan);
  // Internal partition for Captain's Safe
  world.fillBox(9, 1, 26, 15, 4, 26, VoxelMaterial.Wood, PaletteId.TimberWarm);
  world.fillBox(15, 1, 27, 15, 4, 31, VoxelMaterial.Wood, PaletteId.TimberWarm);
  world.fillBox(15, 2, 28, 15, 3, 30, VoxelMaterial.Glass, PaletteId.GlassCyan);

  // 2. West Dock Customs Shack (gx 10..22, gz 38..48, gy 1..5)
  world.hollowBox(10, 1, 38, 22, 5, 48, VoxelMaterial.Wood, PaletteId.TimberWarm, {
    roof: true,
    roofMat: VoxelMaterial.Trim,
    roofPalette: PaletteId.TrimSlate,
  });
  world.fillBox(22, 1, 42, 22, 3, 44, VoxelMaterial.Air, 0);
  world.fillBox(13, 2, 38, 19, 3, 38, VoxelMaterial.Glass, PaletteId.GlassCyan);

  // 3. East Steel-Barred Boathouse Vault (gx 46..62, gz 14..28, gy 1..6)
  world.hollowBox(46, 1, 14, 62, 6, 28, VoxelMaterial.Concrete, PaletteId.ConcreteGrey, {
    roof: true,
    roofMat: VoxelMaterial.Steel,
    roofPalette: PaletteId.SteelLight,
  });
  // Iconic steel bar grille across West entrance (vertical bars + crossbars block passage until torched!)
  world.fillBox(46, 1, 19, 46, 4, 23, VoxelMaterial.Air, 0);
  world.fillBox(46, 1, 19, 46, 4, 19, VoxelMaterial.Steel, PaletteId.SteelDark);
  world.fillBox(46, 1, 21, 46, 4, 21, VoxelMaterial.Steel, PaletteId.SteelDark);
  world.fillBox(46, 1, 23, 46, 4, 23, VoxelMaterial.Steel, PaletteId.SteelDark);
  world.fillBox(46, 2, 19, 46, 2, 23, VoxelMaterial.Steel, PaletteId.SteelDark);
  world.fillBox(46, 4, 19, 46, 4, 23, VoxelMaterial.Steel, PaletteId.SteelDark);
  // Destructible brick rear service patch on South wall (alt route via Pipe Bomb / Dump Truck!)
  world.fillBox(52, 1, 28, 56, 4, 28, VoxelMaterial.Brick, PaletteId.BrickTerracotta);

  // 4. East Pier Cargo Shed (gx 46..62, gz 36..50, gy 1..6)
  world.hollowBox(46, 1, 36, 62, 6, 50, VoxelMaterial.Brick, PaletteId.BrickTerracotta, {
    roof: true,
    roofMat: VoxelMaterial.Trim,
    roofPalette: PaletteId.TrimSlate,
  });
  world.fillBox(46, 1, 41, 46, 4, 44, VoxelMaterial.Wood, PaletteId.TimberWarm);
  world.fillBox(50, 3, 50, 58, 4, 50, VoxelMaterial.Glass, PaletteId.GlassCyan);
  // Blue shipping container beside cargo shed
  world.hollowBox(48, 1, 30, 58, 4, 34, VoxelMaterial.Brick, PaletteId.ContainerBlue, {
    roof: true,
    roofMat: VoxelMaterial.Brick,
    roofPalette: PaletteId.ContainerBlue,
  });

  const targets: HeistTargetState[] = [
    createTarget(
      "wpm-req-1",
      "Harbor GPS Buoy",
      true,
      true,
      14,
      1,
      20,
      { gx: 24, gy: 3, gz: 20 },
      { gx: 25, gy: 3, gz: 20 },
    ),
    createTarget(
      "wpm-req-2",
      "Customs Manifest PC",
      true,
      true,
      16,
      1,
      43,
      { gx: 16, gy: 3, gz: 47 },
      { gx: 16, gy: 3, gz: 48 },
    ),
    createTarget(
      "wpm-req-3",
      "Smuggler Ledger",
      true,
      true,
      55,
      1,
      21,
      { gx: 55, gy: 3, gz: 15 },
      { gx: 55, gy: 3, gz: 14 },
    ),
    createTarget(
      "wpm-req-4",
      "Marine Radar Core",
      true,
      true,
      54,
      1,
      43,
      { gx: 47, gy: 3, gz: 43 },
      { gx: 46, gy: 3, gz: 43 },
    ),
    createTarget("wpm-opt-1", "Captain's Safe", false, false, 11, 1, 29),
    createTarget("wpm-opt-2", "Dockside Lockbox", false, false, 59, 1, 47),
  ];

  const vehicles: VehicleState[] = [
    createVehicle("wpm-dump-truck", "dump-truck", 52, 57, Math.PI),
    createVehicle("wpm-sports-car", "sports-car", 22, 49, Math.PI),
  ];

  const propaneTanks: PropaneTankState[] = [
    createPropane("wpm-prop-1", 44, 1, 21, 0),
    createPropane("wpm-prop-2", 54, 1, 29, 0.7),
    createPropane("wpm-prop-3", 26, 1, 22, 1.3),
    createPropane("wpm-prop-4", 24, 1, 43, 0.4),
    createPropane("wpm-prop-5", 44, 1, 43, 2.2),
  ];

  const staticDecor: StaticDecorItem[] = [
    { kind: "dock-post", pos: cellCenter(29, 1, 16), yaw: 0, scale: 1 },
    { kind: "dock-post", pos: cellCenter(29, 1, 34), yaw: 0, scale: 1 },
    { kind: "dock-post", pos: cellCenter(29, 1, 48), yaw: 0, scale: 1 },
    { kind: "dock-post", pos: cellCenter(42, 1, 16), yaw: 0, scale: 1 },
    { kind: "dock-post", pos: cellCenter(42, 1, 34), yaw: 0, scale: 1 },
    { kind: "dock-post", pos: cellCenter(42, 1, 48), yaw: 0, scale: 1 },
    { kind: "lamppost", pos: cellCenter(28, 1, 56), yaw: Math.PI / 2, scale: 1 },
    { kind: "lamppost", pos: cellCenter(44, 1, 56), yaw: -Math.PI / 2, scale: 1 },
  ];
  addPerimeterPines(staticDecor);

  const buildingFootprints: BuildingFootprint[] = [
    makeFootprint("WEST BOATYARD", 8, 14, 25, 32, "#6E5238"),
    makeFootprint("CUSTOMS SHACK", 10, 38, 22, 48, "#8A6A42"),
    makeFootprint("STEEL VAULT", 46, 14, 62, 28, "#66707A"),
    makeFootprint("CARGO SHED", 46, 36, 62, 50, "#9E4322"),
    makeFootprint("MARINA CANAL", 31, 4, 40, 52, "#1E4560"),
  ];

  return { targets, vehicles, propaneTanks, staticDecor, buildingFootprints };
}

function buildVillaGordon(world: VoxelWorld): BuiltMissionLayout {
  world.clear();

  // Estate grounds: manicured grass, concrete travertine terraces & wide driveway
  world.fillBox(0, 0, 0, GRID_X - 1, 0, GRID_Z - 1, VoxelMaterial.Ground, PaletteId.Grass);
  world.fillBox(8, 0, 8, 63, 0, 66, VoxelMaterial.Ground, PaletteId.ConcreteWhite);
  world.fillBox(12, 0, 48, 60, 0, 66, VoxelMaterial.Ground, PaletteId.AsphaltWet);
  // Courtyard swimming pool (gx 28..44, gz 38..47)
  world.fillBox(28, 0, 38, 44, 0, 47, VoxelMaterial.Water, PaletteId.WaterPool);

  // Decorative estate hedges along flanks
  world.fillBox(7, 1, 10, 7, 2, 58, VoxelMaterial.Foliage, PaletteId.FoliageHedge);
  world.fillBox(64, 1, 10, 64, 2, 58, VoxelMaterial.Foliage, PaletteId.FoliageHedge);
  world.fillBox(7, 1, 7, 64, 2, 7, VoxelMaterial.Foliage, PaletteId.FoliageHedge);

  // 1. Two-Story Cantilevered Modernist Villa (gx 14..58, gz 12..32)
  // Ground floor walls (gy 1..5)
  world.hollowBox(14, 1, 12, 58, 5, 32, VoxelMaterial.Concrete, PaletteId.ConcreteWhite, {
    roof: false,
  });
  // Huge modernist panoramic glass curtain walls facing courtyard & pool
  world.fillBox(17, 1, 32, 28, 4, 32, VoxelMaterial.Glass, PaletteId.GlassCyan);
  world.fillBox(44, 1, 32, 55, 4, 32, VoxelMaterial.Glass, PaletteId.GlassCyan);
  // Center wide foyer entry (open archway flanked by glass)
  world.fillBox(33, 1, 32, 39, 4, 32, VoxelMaterial.Air, 0);
  // Interior gallery partition walls (destructible wood/trim)
  world.fillBox(30, 1, 13, 30, 5, 27, VoxelMaterial.Trim, PaletteId.TrimCream);
  world.fillBox(42, 1, 13, 42, 5, 27, VoxelMaterial.Trim, PaletteId.TrimCream);
  // Doorways through interior partitions
  world.fillBox(30, 1, 20, 30, 3, 23, VoxelMaterial.Air, 0);
  world.fillBox(42, 1, 20, 42, 3, 23, VoxelMaterial.Air, 0);

  // 2nd Floor Cantilevered Slab (gy = 6, gx 16..56, gz 12..34)
  world.fillBox(16, 6, 12, 56, 6, 34, VoxelMaterial.Concrete, PaletteId.ConcreteWhite);
  // Stairwell opening in 2nd-floor slab above central stairs (gx 34..38, gz 15..22)
  world.fillBox(34, 6, 15, 38, 6, 22, VoxelMaterial.Air, 0);

  // Built-in central modernist staircase (gx 34..38, gz 21 -> 16 stepping gy 1 -> 5 -> onto gy 6)
  // Step up cleanly one voxel at a time (PLAYER_STEP_HEIGHT = 0.82 > VOXEL_SIZE = 0.75!)
  world.fillBox(34, 1, 21, 38, 1, 21, VoxelMaterial.Wood, PaletteId.TimberWarm);
  world.fillBox(34, 1, 20, 38, 2, 20, VoxelMaterial.Wood, PaletteId.TimberWarm);
  world.fillBox(34, 1, 19, 38, 3, 19, VoxelMaterial.Wood, PaletteId.TimberWarm);
  world.fillBox(34, 1, 18, 38, 4, 18, VoxelMaterial.Wood, PaletteId.TimberWarm);
  world.fillBox(34, 1, 17, 38, 5, 17, VoxelMaterial.Wood, PaletteId.TimberWarm);
  world.fillBox(34, 1, 16, 38, 5, 16, VoxelMaterial.Wood, PaletteId.TimberWarm);
  // Upper landing connects seamlessly to 2nd floor at gz 12..14 (gy = 6)
  world.fillBox(34, 6, 15, 38, 6, 15, VoxelMaterial.Wood, PaletteId.TimberWarm);

  // 2nd Floor Penthouse Walls (gy 7..10, gx 16..56, gz 12..29) + Flat Roof (gy 11)
  world.hollowBox(16, 7, 12, 56, 11, 29, VoxelMaterial.Concrete, PaletteId.ConcreteWhite, {
    roof: true,
    roofMat: VoxelMaterial.Concrete,
    roofPalette: PaletteId.ConcreteWhite,
  });
  // Expansive glass terrace wall & balcony doors overlooking the courtyard
  world.fillBox(19, 7, 29, 31, 9, 29, VoxelMaterial.Glass, PaletteId.GlassCyan);
  world.fillBox(41, 7, 29, 53, 9, 29, VoxelMaterial.Glass, PaletteId.GlassCyan);
  world.fillBox(34, 7, 29, 38, 9, 29, VoxelMaterial.Air, 0);
  // Skylight on penthouse roof
  world.fillBox(28, 11, 17, 44, 11, 24, VoxelMaterial.Glass, PaletteId.GlassCyan);
  // Sleek glass railing along cantilevered balcony edge (gz = 34, gy = 7)
  world.fillBox(16, 7, 34, 56, 7, 34, VoxelMaterial.Glass, PaletteId.GlassCyan);

  // 2. Red Shipping Container staged directly below the 2nd-floor west balcony!
  // Top at gy = 4 (y = 3.75m), balcony floor at gy = 6 (y = 5.25m) -> iconic diagonal Plank Gun ramp!
  world.hollowBox(18, 1, 36, 25, 4, 40, VoxelMaterial.Brick, PaletteId.ContainerRed, {
    roof: true,
    roofMat: VoxelMaterial.Brick,
    roofPalette: PaletteId.ContainerRed,
  });

  // 3. East Courtyard Poolhouse / Garage (gx 52..62, gz 40..50, gy 1..5)
  world.hollowBox(52, 1, 40, 62, 5, 50, VoxelMaterial.Concrete, PaletteId.ConcreteWhite, {
    roof: true,
    roofMat: VoxelMaterial.Trim,
    roofPalette: PaletteId.TrimCream,
  });
  world.fillBox(52, 1, 43, 52, 3, 46, VoxelMaterial.Wood, PaletteId.TimberWarm);
  world.fillBox(54, 2, 40, 60, 3, 40, VoxelMaterial.Glass, PaletteId.GlassCyan);

  const targets: HeistTargetState[] = [
    createTarget(
      "vg-req-1",
      "West Wing Painting",
      true,
      true,
      20,
      1,
      21,
      { gx: 15, gy: 3, gz: 21 },
      { gx: 14, gy: 3, gz: 21 },
    ),
    createTarget(
      "vg-req-2",
      "East Sculpture Pedestal",
      true,
      true,
      50,
      1,
      21,
      { gx: 57, gy: 3, gz: 21 },
      { gx: 58, gy: 3, gz: 21 },
    ),
    createTarget(
      "vg-req-3",
      "Penthouse Masterpiece",
      true,
      true,
      24,
      7,
      22,
      { gx: 24, gy: 9, gz: 13 },
      { gx: 24, gy: 9, gz: 12 },
    ),
    createTarget(
      "vg-req-4",
      "Master Vault Terminal",
      true,
      true,
      48,
      7,
      20,
      { gx: 48, gy: 9, gz: 13 },
      { gx: 48, gy: 9, gz: 12 },
    ),
    createTarget(
      "vg-req-5",
      "Poolhouse Server",
      true,
      true,
      57,
      1,
      45,
      { gx: 57, gy: 3, gz: 49 },
      { gx: 57, gy: 3, gz: 50 },
    ),
    createTarget("vg-opt-1", "Balcony Jewelry Safe", false, false, 36, 7, 31),
    createTarget("vg-opt-2", "Courtyard Wine Safe", false, false, 45, 1, 15),
  ];

  const vehicles: VehicleState[] = [
    createVehicle("vg-sports-car", "sports-car", 16, 52, Math.PI),
    createVehicle("vg-dump-truck", "dump-truck", 54, 57, Math.PI + 0.25),
  ];

  const propaneTanks: PropaneTankState[] = [
    createPropane("vg-prop-1", 12, 1, 22, 0),
    createPropane("vg-prop-2", 60, 1, 22, 0.9),
    createPropane("vg-prop-3", 50, 1, 45, 1.5),
    createPropane("vg-prop-4", 26, 1, 37, 0.3),
    createPropane("vg-prop-5", 22, 7, 32, 1.1),
  ];

  const staticDecor: StaticDecorItem[] = [
    { kind: "olive-tree", pos: cellCenter(12, 1, 40), yaw: 0.4, scale: 1.1 },
    { kind: "olive-tree", pos: cellCenter(12, 1, 46), yaw: 1.6, scale: 1.0 },
    { kind: "olive-tree", pos: cellCenter(48, 1, 36), yaw: 2.3, scale: 1.1 },
    { kind: "lamppost", pos: cellCenter(29, 1, 56), yaw: Math.PI / 2, scale: 1 },
    { kind: "lamppost", pos: cellCenter(43, 1, 56), yaw: -Math.PI / 2, scale: 1 },
    { kind: "bollard", pos: cellCenter(30, 1, 65), yaw: 0, scale: 1 },
    { kind: "bollard", pos: cellCenter(42, 1, 65), yaw: 0, scale: 1 },
  ];
  addPerimeterPines(staticDecor);

  const buildingFootprints: BuildingFootprint[] = [
    makeFootprint("VILLA GORDON", 14, 12, 58, 34, "#D8CFC0"),
    makeFootprint("COURTYARD POOL", 28, 38, 44, 47, "#248EA8"),
    makeFootprint("RED CONTAINER", 18, 36, 25, 40, "#B8332A"),
    makeFootprint("POOLHOUSE", 52, 40, 62, 50, "#CBC2B4"),
  ];

  return { targets, vehicles, propaneTanks, staticDecor, buildingFootprints };
}

export function buildMissionWorld(missionId: MissionId, world: VoxelWorld): BuiltMissionLayout {
  switch (missionId) {
    case "lee-chemicals":
      return buildLeeChemicals(world);
    case "west-point-marina":
      return buildWestPointMarina(world);
    case "villa-gordon":
      return buildVillaGordon(world);
  }
}
