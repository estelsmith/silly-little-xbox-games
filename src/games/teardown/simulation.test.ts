import { describe, expect, it } from "vitest";
import { lookDirection } from "../../shared/gameMath.ts";
import {
  ALARM_DURATION_RELAXED,
  ALARM_DURATION_STANDARD,
  MAX_PLACED_PLANKS,
  MAX_SPRAY_MARKS,
  PLAYER_EYE_CROUCH,
  PLAYER_EYE_STAND,
  VOXEL_SIZE,
} from "./constants.ts";
import { EMPTY_FRAME_INPUT, TeardownSimulation } from "./simulation.ts";
import { createDefaultTeardownSave } from "./storage.ts";
import { VoxelMaterial, type FrameInput } from "./types.ts";

function makeInput(overrides: Partial<FrameInput> = {}): FrameInput {
  return { ...EMPTY_FRAME_INPUT, ...overrides };
}

describe("TeardownSimulation", () => {
  it("loads missions cleanly, toggles relaxed timer and sandbox, and handles movement/crouch/jump", () => {
    const sim = new TeardownSimulation("lee-chemicals", true);
    expect(sim.mode).toBe("title");
    expect(sim.phase).toBe("planning");

    // Does not step while in title mode
    const beforeX = sim.player.x;
    sim.step(0.05, makeInput({ moveY: -1 }));
    expect(sim.player.x).toBe(beforeX);

    sim.setRelaxedTimer(true);
    expect(sim.alarmDuration).toBe(ALARM_DURATION_RELAXED);
    sim.setRelaxedTimer(false);
    expect(sim.alarmDuration).toBe(ALARM_DURATION_STANDARD);

    sim.loadMission("lee-chemicals", { startPlaying: true, sandbox: false });
    expect(sim.mode).toBe("playing");

    // Move forward (-Z since spawnYaw = PI) and sprint ramp
    const startZ = sim.player.z;
    for (let i = 0; i < 20; i += 1) {
      sim.step(0.05, makeInput({ moveY: -1 }));
    }
    expect(sim.player.z).toBeLessThan(startZ - 4);
    expect(sim.player.sprintFactor).toBeGreaterThan(0.5);

    // Crouch toggles eye height cleanly
    sim.step(0.02, makeInput({ crouchJustPressed: true }));
    expect(sim.player.crouching).toBe(true);
    expect(sim.getPlayerEyePos().y - sim.player.y).toBeCloseTo(PLAYER_EYE_CROUCH);
    sim.step(0.02, makeInput({ crouchJustPressed: true }));
    expect(sim.player.crouching).toBe(false);
    expect(sim.getPlayerEyePos().y - sim.player.y).toBeCloseTo(PLAYER_EYE_STAND);

    // Jump leaves ground and lands back cleanly
    sim.step(0.02, makeInput({ jumpJustPressed: true }));
    expect(sim.player.grounded).toBe(false);
    expect(sim.player.vy).toBeGreaterThan(5);
    for (let i = 0; i < 40; i += 1) {
      sim.step(0.05, makeInput());
    }
    expect(sim.player.grounded).toBe(true);
    expect(sim.player.y).toBeCloseTo(VOXEL_SIZE, 2);

    // Verify look direction math
    expect(lookDirection(0, 0)).toEqual({ x: 0, y: -0, z: 1 });
  });

  it("auto-steps up Villa Gordon stairs and supports walking up diagonal Plank Gun bridges", () => {
    const sim = new TeardownSimulation("villa-gordon", false);
    // Position at bottom of central Villa Gordon staircase (gx=36, gz=23 -> facing -Z up stairs)
    sim.setPose(36.5 * VOXEL_SIZE, VOXEL_SIZE, 23 * VOXEL_SIZE, Math.PI, 0);
    for (let i = 0; i < 45; i += 1) {
      sim.step(0.05, makeInput({ moveY: -1 }));
    }
    // Climbed up the single-voxel staircase well above ground level!
    expect(sim.player.y).toBeGreaterThan(VOXEL_SIZE * 4);

    // Test walking up a diagonal plank ramp placed from ground to elevated platform
    sim.loadMission("lee-chemicals", { startPlaying: true });
    const start = { x: 27, y: VOXEL_SIZE, z: 42 };
    const end = { x: 27, y: VOXEL_SIZE + 2.4, z: 37 };
    const plank = sim.placePlankDirect(start, end);
    expect(plank).not.toBeNull();
    // Invalid tiny plank rejected
    expect(sim.placePlankDirect(start, { x: 27.1, y: VOXEL_SIZE, z: 42 })).toBeNull();

    sim.setPose(27, VOXEL_SIZE, 41.8, Math.PI, 0);
    for (let i = 0; i < 8; i += 1) {
      sim.step(0.05, makeInput({ moveY: -1 }));
    }
    expect(sim.player.y).toBeGreaterThan(VOXEL_SIZE + 1.1);
  });

  it("exercises all 7 tools: Sledgehammer, Spray Can, Shotgun, Blowtorch, Plank Gun, Pipe Bomb, Extinguisher", () => {
    const sim = new TeardownSimulation("west-point-marina", false);
    // Stand facing the steel-barred boathouse vault at gx=46, gz=19 (steel bars at gx=46)
    sim.setPose(44.2 * VOXEL_SIZE, VOXEL_SIZE, 19.5 * VOXEL_SIZE, Math.PI / 2, 0);

    // 1. Sledgehammer cannot break steel (hardness 5 > 3), but does swing
    sim.selectTool("sledgehammer");
    sim.step(0.02, makeInput({ fireJustPressed: true }));
    expect(sim.player.swingTimer).toBeGreaterThan(0);
    expect(sim.world.getMaterial(46, 2, 19)).toBe(VoxelMaterial.Steel);

    // 2. Blowtorch melts Steel bars!
    sim.selectTool("blowtorch");
    for (let i = 0; i < 6; i += 1) {
      sim.step(0.05, makeInput({ fireHeld: true }));
    }
    expect(sim.blowtorchActive).toBe(true);
    expect(sim.world.getMaterial(46, 2, 19)).toBe(VoxelMaterial.Air);
    expect(sim.toolAmmo.blowtorch).toBeLessThan(100);

    // 3. Spray Can paints arrows & marks onto wall/floor and caps ring buffer
    sim.selectTool("spray-can");
    sim.setPose(36 * VOXEL_SIZE, VOXEL_SIZE, 56 * VOXEL_SIZE, Math.PI, 0.8);
    sim.step(0.02, makeInput({ fireJustPressed: true }));
    expect(sim.sprayMarks.length).toBe(1);
    expect(sim.sprayMarks[0]?.isArrow).toBe(true);
    for (let i = 0; i < MAX_SPRAY_MARKS + 5; i += 1) {
      sim.addSprayMarkDirect({ x: 20, y: 0.78, z: 20 }, { x: 0, y: 1, z: 0 }, 0, false);
    }
    expect(sim.sprayMarks.length).toBe(MAX_SPRAY_MARKS);

    // 4. Shotgun carves brick wall on Lee Chemicals and decrements ammo
    sim.loadMission("lee-chemicals", { startPlaying: true });
    // Aim directly at Main Warehouse south brick wall (gz=30)
    sim.setPose(15.5 * VOXEL_SIZE, VOXEL_SIZE, 33 * VOXEL_SIZE, Math.PI, 0);
    sim.selectTool("shotgun");
    const ammoBefore = sim.toolAmmo.shotgun ?? 0;
    sim.step(0.02, makeInput({ fireJustPressed: true }));
    expect(sim.toolAmmo.shotgun).toBe(ammoBefore - 1);
    expect(sim.demolishedVoxels).toBeGreaterThan(0);
    expect(sim.player.recoilTimer).toBeGreaterThan(0);

    // 5. Plank Gun two-click workflow + alt cancel + max plank cap
    sim.selectTool("plank-gun");
    sim.setPose(36 * VOXEL_SIZE, VOXEL_SIZE, 54 * VOXEL_SIZE, Math.PI, 0.7);
    sim.step(0.02, makeInput({ fireJustPressed: true }));
    expect(sim.plankAnchor).not.toBeNull();
    // Cancel anchor with alt
    sim.step(0.02, makeInput({ altJustPressed: true }));
    expect(sim.plankAnchor).toBeNull();

    // Place valid plank between two clicks
    sim.step(0.02, makeInput({ fireJustPressed: true }));
    sim.setPose(36 * VOXEL_SIZE, VOXEL_SIZE, 51 * VOXEL_SIZE, Math.PI, 0.7);
    sim.step(0.02, makeInput()); // updates live preview
    expect(sim.plankPreviewEnd).not.toBeNull();
    sim.step(0.02, makeInput({ fireJustPressed: true }));
    expect(sim.planks.length).toBe(1);
    for (let i = 0; i < MAX_PLACED_PLANKS + 3; i += 1) {
      sim.placePlankDirect({ x: 20, y: 0.75, z: 40 }, { x: 22, y: 0.75, z: 40 });
    }
    expect(sim.planks.length).toBe(MAX_PLACED_PLANKS);

    // 6. Pipe Bomb throw, physics, fuse detonation & fire creation
    sim.selectTool("pipe-bomb");
    // Face timber guard shack (gx=22, gz=40)
    sim.setPose(24.5 * VOXEL_SIZE, VOXEL_SIZE, 40 * VOXEL_SIZE, -Math.PI / 2, 0);
    sim.step(0.02, makeInput({ fireJustPressed: true }));
    expect(sim.bombs.length).toBe(1);
    const brokenBeforeBomb = sim.demolishedVoxels;
    for (let i = 0; i < 55; i += 1) {
      sim.step(0.05, makeInput());
    }
    expect(sim.bombs.length).toBe(0);
    expect(sim.demolishedVoxels).toBeGreaterThan(brokenBeforeBomb);

    // 7. Blowtorch ignites intact wood wall & Extinguisher puts it out cleanly
    sim.loadMission("lee-chemicals", { startPlaying: true });
    sim.selectTool("blowtorch");
    // Face intact west timber wall of guard shack (gx=12, gz=43) from gx=10.2 looking +X
    sim.setPose(10.2 * VOXEL_SIZE, VOXEL_SIZE, 43 * VOXEL_SIZE, Math.PI / 2, 0);
    for (let i = 0; i < 6; i += 1) {
      sim.step(0.05, makeInput({ fireHeld: true }));
    }
    expect(sim.fires.length).toBeGreaterThan(0);

    sim.selectTool("extinguisher");
    for (let i = 0; i < 6; i += 1) {
      sim.step(0.05, makeInput({ fireHeld: true }));
    }
    expect(sim.extinguisherActive).toBe(true);
    expect(sim.fires.length).toBe(0);
    expect(sim.drainEvents().some((e) => e.type === "fire-extinguished")).toBe(true);
  });

  it("supports grabbing/throwing propane tanks and chain-detonating explosives", () => {
    const sim = new TeardownSimulation("lee-chemicals", false);
    const tank = sim.propaneTanks[0];
    expect(tank).toBeDefined();
    if (!tank) return;

    // Move next to propane tank and grab with alt
    sim.setPose(tank.x, VOXEL_SIZE, tank.z + 1.5, Math.PI, 0);
    expect(sim.computeActivePrompt()?.kind).toBe("propane");
    sim.step(0.02, makeInput({ altJustPressed: true }));
    expect(tank.carried).toBe(true);
    expect(sim.player.carriedPropaneId).toBe(tank.id);

    // Step moves tank in front of player
    sim.step(0.05, makeInput());
    expect(sim.computeActivePrompt()?.label).toContain("THROW");

    // Throw directly into brick warehouse wall (gz=30) at high speed -> detonates on impact!
    sim.setPose(17 * VOXEL_SIZE, VOXEL_SIZE, 31.8 * VOXEL_SIZE, Math.PI, 0);
    sim.step(0.02, makeInput({ altJustPressed: true }));
    expect(tank.carried).toBe(false);
    for (let i = 0; i < 20; i += 1) {
      sim.step(0.04, makeInput());
    }
    expect(tank.exploded).toBe(true);
    const events = sim.drainEvents();
    expect(events.some((e) => e.type === "explosion")).toBe(true);
  });

  it("drives vehicles, rams brick walls with Dump Truck, and exits safely", () => {
    const sim = new TeardownSimulation("lee-chemicals", false);
    const truck = sim.vehicles.find((v) => v.kind === "dump-truck");
    expect(truck).toBeDefined();
    if (!truck) return;

    // Position player right next to Dump Truck and enter via interact
    sim.setPose(truck.x, VOXEL_SIZE, truck.z + 2.0, Math.PI, 0);
    expect(sim.computeActivePrompt()?.kind).toBe("vehicle");
    sim.step(0.02, makeInput({ interactJustPressed: true }));
    expect(sim.activeVehicleId).toBe(truck.id);
    expect(truck.occupant).toBe(true);

    // Align truck straight north (-Z) toward brick warehouse south wall (gz=30) and ram!
    truck.x = 15.5 * VOXEL_SIZE;
    truck.z = 36 * VOXEL_SIZE;
    truck.yaw = Math.PI;
    const brokenBefore = sim.demolishedVoxels;
    for (let i = 0; i < 35; i += 1) {
      sim.step(0.05, makeInput({ fireHeld: true }));
    }
    expect(sim.demolishedVoxels).toBeGreaterThan(brokenBefore);
    const events = sim.drainEvents();
    expect(events.some((e) => e.type === "vehicle-ram")).toBe(true);

    // Brake/reverse + handbrake + exit safely
    sim.step(0.05, makeInput({ altHeld: true, moveX: 0.8 }));
    sim.step(0.05, makeInput({ jumpHeld: true }));
    sim.step(0.02, makeInput({ interactJustPressed: true }));
    expect(sim.activeVehicleId).toBeNull();
    expect(truck.occupant).toBe(false);
  });

  it("runs full two-act heist loop: auto Prep Snapshot, alarm wire trigger, Retry From Prep, Victory stars, and Alarm Failure", () => {
    const sim = new TeardownSimulation("lee-chemicals", false);

    // Verify tool cycling & direct slots
    sim.step(0.02, makeInput({ cycleToolDelta: 1 }));
    expect(sim.selectedTool).toBe("spray-can");
    sim.step(0.02, makeInput({ directToolSlot: 5 }));
    expect(sim.selectedTool).toBe("pipe-bomb");

    // Break a voxel during planning before alarm triggers
    sim.detonateAt({ x: 15.5 * VOXEL_SIZE, y: 1.5, z: 30.5 * VOXEL_SIZE }, 1.2, 3);
    const prepDemolished = sim.demolishedVoxels;
    expect(prepDemolished).toBeGreaterThan(0);
    expect(sim.hasPrepSnapshot).toBe(false);

    // Stealing first alarm-wired target auto-captures Pre-Alarm Prep Snapshot & starts 60s Alarm!
    const req1 = sim.targets.find((t) => t.id === "lc-req-1");
    expect(req1).toBeDefined();
    if (!req1) return;

    sim.setPose(req1.pos.x, req1.pos.y, req1.pos.z + 1.0, Math.PI, 0);
    expect(sim.computeActivePrompt()?.kind).toBe("target");
    sim.step(0.02, makeInput({ interactJustPressed: true }));
    expect(sim.phase).toBe("alarm");
    expect(sim.hasPrepSnapshot).toBe(true);
    expect(req1.collected).toBe(true);

    // Step countdown into final 15s -> searchlight sweeps; hit 0 -> mission failed!
    sim.setAlarmTime(10);
    sim.step(0.1, makeInput());
    expect(sim.searchlightAngle).toBeGreaterThan(0);
    sim.setAlarmTime(0.05);
    sim.step(0.1, makeInput());
    expect(sim.mode).toBe("failed");
    expect(sim.endSummary?.victory).toBe(false);

    // Retry From Prep restores exact pre-alarm state (hole intact, targets uncollected, planning phase)!
    const revBefore = sim.worldRevision;
    expect(sim.retryFromPrep()).toBe(true);
    expect(sim.worldRevision).toBe(revBefore + 1);
    expect(sim.mode).toBe("playing");
    expect(sim.phase).toBe("planning");
    expect(sim.demolishedVoxels).toBe(prepDemolished);
    expect(sim.targets.every((t) => !t.collected)).toBe(true);

    // Destroying an alarm support wall voxel also trips the alarm!
    const sup = sim.targets[0]?.alarmSupportVoxel;
    expect(sup).not.toBeNull();
    if (sup) {
      sim.world.setVoxel(sup.x, sup.y, sup.z, VoxelMaterial.Air, 0);
      sim.step(0.02, makeInput());
      expect(sim.phase).toBe("alarm");
    }

    // Collect all required + optional targets with >=15s left and escape at Escape Van -> 3 Stars!
    for (let i = 0; i < sim.targets.length; i += 1) {
      sim.collectTarget(i);
    }
    sim.setAlarmTime(25.4);
    sim.setPose(sim.mission.escapeZonePos.x, VOXEL_SIZE, sim.mission.escapeZonePos.z, 0, 0);
    expect(sim.computeActivePrompt()?.kind).toBe("escape");
    sim.step(0.02, makeInput({ interactJustPressed: true }));
    expect(sim.mode).toBe("victory");
    expect(sim.endSummary?.stars).toBe(3);
    expect(sim.endSummary?.score).toBeGreaterThan(3000);

    // Snapshot & debug summary shapes
    const hud = sim.getHudSnapshot("victory", "xbox", false, createDefaultTeardownSave().missions);
    expect(hud.mode).toBe("victory");
    expect(hud.canEscape).toBe(true);
    expect(hud.inputMode).toBe("xbox");

    const dbg = sim.getDebugSummary();
    expect(dbg.missionId).toBe("lee-chemicals");
    expect(dbg.requiredCollected).toBe(dbg.requiredTotal);
    expect(dbg.hasPrepSnapshot).toBe(true);
  });

  it("disables alarms and preserves infinite ammo in Sandbox mode", () => {
    const sim = new TeardownSimulation("lee-chemicals", false);
    sim.setSandbox(true);
    expect(sim.phase).toBe("sandbox");

    sim.selectTool("shotgun");
    const ammoBefore = sim.toolAmmo.shotgun;
    sim.step(0.02, makeInput({ fireJustPressed: true }));
    expect(sim.toolAmmo.shotgun).toBe(ammoBefore);

    // Stealing alarm-wired target does not trigger alarm in sandbox
    expect(sim.collectTarget("lc-req-1")).toBe(true);
    expect(sim.phase).toBe("sandbox");
    expect(sim.triggerAlarm()).toBe(false);

    // Restart mission resets everything cleanly
    sim.restartMission();
    expect(sim.targets.every((t) => !t.collected)).toBe(true);
    sim.clearToast();
    expect(sim.toastText).toBeNull();
  });

  it("handles water wading safely in West Point Marina without falling out of bounds", () => {
    const sim = new TeardownSimulation("west-point-marina", false);
    // Drop into central canal (gx=35, gz=20 is Water)
    sim.setPose(35.5 * VOXEL_SIZE, VOXEL_SIZE, 20.5 * VOXEL_SIZE, 0, 0);
    for (let i = 0; i < 20; i += 1) {
      sim.step(0.05, makeInput());
    }
    expect(sim.player.inWater).toBe(true);
    expect(sim.player.y).toBeGreaterThanOrEqual(VOXEL_SIZE * 0.45);
    // Can jump out of water
    sim.step(0.02, makeInput({ jumpJustPressed: true }));
    expect(sim.player.vy).toBeGreaterThan(4);
  });

  it("handles edge cases: empty ammo, propane ignition/dousing, shotgun/sledge propane hits, vehicle escape, and fire lifecycle", () => {
    const sim = new TeardownSimulation("lee-chemicals", false);

    // Sledgehammer hitting propane tank detonates it
    const tank1 = sim.propaneTanks[0];
    expect(tank1).toBeDefined();
    if (tank1) {
      sim.setPose(tank1.x, VOXEL_SIZE, tank1.z + 1.4, Math.PI, 0.55);
      sim.selectTool("sledgehammer");
      sim.step(0.02, makeInput({ fireJustPressed: true }));
      expect(tank1.exploded).toBe(true);
    }

    // Shotgun hitting propane tank detonates it
    const tank2 = sim.propaneTanks[1];
    expect(tank2).toBeDefined();
    if (tank2) {
      sim.setPose(tank2.x, VOXEL_SIZE, tank2.z + 3.0, Math.PI, 0.32);
      sim.selectTool("shotgun");
      sim.step(0.02, makeInput({ fireJustPressed: true }));
      expect(tank2.exploded).toBe(true);
    }

    // Blowtorch ignites propane tank fuse; extinguisher douses fuse; re-ignite & let fuse expire
    const tank3 = sim.propaneTanks[2];
    expect(tank3).toBeDefined();
    if (tank3) {
      sim.setPose(tank3.x, VOXEL_SIZE, tank3.z + 1.5, Math.PI, 0.55);
      sim.selectTool("blowtorch");
      for (let i = 0; i < 4; i += 1) {
        sim.step(0.05, makeInput({ fireHeld: true }));
      }
      expect(tank3.fuseTimer).toBeGreaterThan(0);

      // Extinguisher douses fuse
      sim.selectTool("extinguisher");
      for (let i = 0; i < 4; i += 1) {
        sim.step(0.05, makeInput({ fireHeld: true }));
      }
      expect(tank3.fuseTimer).toBe(0);

      // Ignite again and let fuse detonate
      tank3.fuseTimer = 0.05;
      sim.step(0.1, makeInput());
      expect(tank3.exploded).toBe(true);
    }

    // Empty ammo check shows toast & blocks firing
    sim.toolAmmo.shotgun = 0;
    sim.selectTool("shotgun");
    sim.step(0.02, makeInput({ fireJustPressed: true }));
    expect(sim.toastText).toContain("EMPTY");

    // Plank gun span validation & empty ammo check
    sim.selectTool("plank-gun");
    sim.setPose(36 * VOXEL_SIZE, VOXEL_SIZE, 54 * VOXEL_SIZE, Math.PI, 0.7);
    sim.step(0.02, makeInput({ fireJustPressed: true }));
    sim.step(0.02, makeInput({ fireJustPressed: true })); // same spot -> too short
    expect(sim.toastText).toContain("0.6m");

    // Fire spread and burnout lifecycle
    sim.loadMission("lee-chemicals", { startPlaying: true });
    sim.selectTool("blowtorch");
    sim.setPose(10.2 * VOXEL_SIZE, VOXEL_SIZE, 43 * VOXEL_SIZE, Math.PI / 2, 0);
    for (let i = 0; i < 6; i += 1) {
      sim.step(0.05, makeInput({ fireHeld: true }));
    }
    expect(sim.fires.length).toBeGreaterThan(0);
    // Advance time so fire spreads once and then eventually burns out
    for (let i = 0; i < 180; i += 1) {
      sim.step(0.1, makeInput());
    }
    expect(sim.fires.length).toBe(0);

    // Escaping directly inside a vehicle at the Escape Zone triggers victory
    sim.loadMission("lee-chemicals", { startPlaying: true });
    for (let i = 0; i < sim.targets.length; i += 1) {
      if (sim.targets[i]?.required) {
        sim.collectTarget(i);
      }
    }
    expect(sim.enterVehicle()).toBe(true);
    const veh = sim.activeVehicle;
    expect(veh).not.toBeNull();
    if (veh) {
      veh.x = sim.mission.escapeZonePos.x;
      veh.z = sim.mission.escapeZonePos.z;
      expect(sim.computeActivePrompt()?.kind).toBe("escape");
      sim.step(0.02, makeInput({ interactJustPressed: true }));
      expect(sim.mode).toBe("victory");
      expect(sim.endSummary?.stars).toBe(2); // >=15s left, optional not collected -> 2 stars
    }
  });

  it("keeps player grounded every frame on flat ground, lands fast falls on thin slabs, and blocks plank ceiling wedging", () => {
    const sim = new TeardownSimulation("villa-gordon", false);

    // Walking on flat ground keeps grounded === true every single frame (no 4cm bobble/flicker)
    for (let i = 0; i < 30; i += 1) {
      sim.step(1 / 60, makeInput({ moveY: -1 }));
      expect(sim.player.grounded).toBe(true);
      expect(sim.player.y).toBeCloseTo(VOXEL_SIZE, 4);
    }

    // Fast downward fall onto Villa Gordon 1-voxel-thick 2nd-floor slab (gy=6, top=7*VOXEL_SIZE=5.25)
    sim.setPose(24.5 * VOXEL_SIZE, 8.2 * VOXEL_SIZE, 22.5 * VOXEL_SIZE, 0, 0);
    sim.player.vy = -18;
    sim.step(0.1, makeInput());
    expect(sim.player.grounded).toBe(true);
    expect(sim.player.y).toBeCloseTo(7 * VOXEL_SIZE, 4);

    // Plank leading beneath a low solid ceiling cannot shove the standing player's head into the ceiling
    sim.loadMission("lee-chemicals", { startPlaying: true });
    // Build a solid ceiling at gy=4 (y=3.0..3.75): standing player on ground (head=2.5m) fits, but plank would push head > 3.0m
    sim.world.fillBox(35, 4, 47, 37, 4, 50, VoxelMaterial.Concrete, 12);
    sim.placePlankDirect(
      { x: 36.5 * VOXEL_SIZE, y: VOXEL_SIZE, z: 51 * VOXEL_SIZE },
      { x: 36.5 * VOXEL_SIZE, y: VOXEL_SIZE + 1.4, z: 48 * VOXEL_SIZE },
    );
    sim.setPose(36.5 * VOXEL_SIZE, VOXEL_SIZE, 50.2 * VOXEL_SIZE, Math.PI, 0);
    for (let i = 0; i < 12; i += 1) {
      sim.step(1 / 60, makeInput({ moveY: -1 }));
    }
    // Head (y + 1.75) stays strictly below the gy=4 ceiling (3.0m)
    expect(sim.player.y + 1.75).toBeLessThanOrEqual(4 * VOXEL_SIZE + 0.05);
  });

  it("blocks West Point Marina steel vault passage until torched and blocks stealing/grabbing through solid walls", () => {
    const sim = new TeardownSimulation("west-point-marina", false);

    // Steel bar grille at gx=46, gz=20 blocks both standing and crouching players before torching
    sim.setPose(45.1 * VOXEL_SIZE, VOXEL_SIZE, 20.5 * VOXEL_SIZE, Math.PI / 2, 0);
    for (let i = 0; i < 15; i += 1) {
      sim.step(1 / 60, makeInput({ moveY: -1 }));
    }
    expect(sim.player.x).toBeLessThan(46 * VOXEL_SIZE);

    sim.step(1 / 60, makeInput({ crouchJustPressed: true }));
    expect(sim.player.crouching).toBe(true);
    for (let i = 0; i < 15; i += 1) {
      sim.step(1 / 60, makeInput({ moveY: -1 }));
    }
    expect(sim.player.x).toBeLessThan(46 * VOXEL_SIZE);

    // Captain's Safe (wpm-opt-1 at gx=11, gz=29) cannot be stolen from outside the intact west wall (gx=8)
    sim.setPose(7.2 * VOXEL_SIZE, VOXEL_SIZE, 29.5 * VOXEL_SIZE, Math.PI / 2, 0);
    expect(sim.computeActivePrompt()?.targetId).not.toBe("wpm-opt-1");
    sim.step(1 / 60, makeInput({ interactJustPressed: true }));
    expect(sim.targets.find((t) => t.id === "wpm-opt-1")?.collected).toBe(false);

    // Once the brick wall at gx=8, gz=29 is breached, Captain's Safe becomes stealable cleanly!
    sim.world.fillBox(8, 1, 28, 8, 3, 30, VoxelMaterial.Air, 0);
    sim.setPose(8.2 * VOXEL_SIZE, VOXEL_SIZE, 29.5 * VOXEL_SIZE, Math.PI / 2, 0);
    expect(sim.computeActivePrompt()?.targetId).toBe("wpm-opt-1");
  });

  it("fixes prep-snapshot retry after wire severing & while driving, vehicle yaw/collision/exit, propane floor/wall, plank reach, and feedback toasts", () => {
    const sim = new TeardownSimulation("lee-chemicals", false);

    // 1. Auto-captured prep snapshot after severing an alarm support wall does NOT instantly re-trip on Retry From Prep
    const sup = sim.targets[0]?.alarmSupportVoxel;
    expect(sup).not.toBeNull();
    if (sup) {
      sim.world.setVoxel(sup.x, sup.y, sup.z, VoxelMaterial.Air, 0);
      sim.step(0.02, makeInput());
      expect(sim.phase).toBe("alarm");
      expect(sim.retryFromPrep()).toBe(true);
      expect(sim.phase).toBe("planning");
      sim.step(0.05, makeInput());
      expect(sim.phase).toBe("planning");
    }

    // 2. Entering a vehicle does NOT fire equipped tool on the same frame; steering updates player.yaw; exit preserves yaw & avoids water
    sim.loadMission("lee-chemicals", { startPlaying: true });
    sim.selectTool("shotgun");
    const ammoBeforeEnter = sim.toolAmmo.shotgun;
    const truck = sim.vehicles[0];
    const car = sim.vehicles[1];
    expect(truck && car).toBeTruthy();
    if (truck && car) {
      sim.setPose(truck.x, VOXEL_SIZE, truck.z + 2.0, Math.PI, 0);
      sim.step(
        0.02,
        makeInput({ interactJustPressed: true, fireJustPressed: true, fireHeld: true }),
      );
      expect(sim.activeVehicleId).toBe(truck.id);
      expect(sim.toolAmmo.shotgun).toBe(ammoBeforeEnter);

      // Drive and steer -> player.yaw tracks vehicle.yaw
      const yawBefore = truck.yaw;
      for (let i = 0; i < 12; i += 1) {
        sim.step(0.05, makeInput({ fireHeld: true, moveX: 1 }));
      }
      expect(truck.yaw).not.toBeCloseTo(yawBefore, 2);
      expect(sim.player.yaw).toBeCloseTo(truck.yaw, 4);

      // Prep snapshot captured while driving restores player cleanly inside vehicle
      sim.capturePrepSnapshot();
      sim.exitVehicle();
      expect(sim.activeVehicleId).toBeNull();
      expect(sim.player.yaw).toBeCloseTo(truck.yaw, 4);
      expect(sim.retryFromPrep()).toBe(true);
      expect(sim.activeVehicleId).toBe(truck.id);
      expect(sim.activeVehicle?.occupant).toBe(true);

      // Vehicle-to-vehicle separation prevents driving through another parked vehicle
      const activeTruck = sim.activeVehicle;
      const activeCar = sim.vehicles[1];
      expect(activeTruck && activeCar).toBeTruthy();
      if (activeTruck && activeCar) {
        activeTruck.x = activeCar.x;
        activeTruck.z = activeCar.z + 3.2;
        activeTruck.yaw = Math.PI;
        activeTruck.speed = 6;
        sim.step(0.05, makeInput({ fireHeld: true }));
        expect(
          Math.hypot(activeTruck.x - activeCar.x, activeTruck.z - activeCar.z),
        ).toBeGreaterThan(2.4);

        // Partial ramming: wooden doorway slats break even when corner grazes concrete base of Chemical Depot
        activeTruck.x = 39.2 * VOXEL_SIZE;
        activeTruck.z = 21.5 * VOXEL_SIZE;
        activeTruck.yaw = Math.PI / 2;
        activeTruck.speed = 8;
        expect(sim.world.getMaterial(42, 1, 21)).toBe(VoxelMaterial.Wood);
        sim.step(0.05, makeInput({ fireHeld: true }));
        expect(sim.world.getMaterial(42, 1, 21)).toBe(VoxelMaterial.Air);
      }
    }

    // 3. Vehicle exit prefers dry dock over canal water on West Point Marina
    sim.loadMission("west-point-marina", { startPlaying: true });
    const marinaTruck = sim.vehicles[0];
    if (marinaTruck) {
      sim.enterVehicle(marinaTruck.id);
      // Park right beside canal east edge (gx=40 is water, gx=41..44 is dry dock), facing south (+Z so left side is +X dry dock, right side is -X water!)
      marinaTruck.x = 42.2 * VOXEL_SIZE;
      marinaTruck.z = 30.0 * VOXEL_SIZE;
      marinaTruck.yaw = Math.PI; // facing North (-Z): -rightX is +X (dry), +rightX is -X (water)
      sim.exitVehicle();
      const exitCell = sim.world.worldToGrid(sim.player.x, 0.2, sim.player.z);
      expect(sim.world.getMaterial(exitCell.gx, 0, exitCell.gz)).not.toBe(VoxelMaterial.Water);
    }

    // 4. Villa Gordon 2nd-floor propane tank stays flush at y=7*VOXEL_SIZE without sinking into floor slab
    sim.loadMission("villa-gordon", { startPlaying: true });
    const upperTank = sim.propaneTanks.find((p) => p.id === "vg-prop-5");
    expect(upperTank).toBeDefined();
    if (upperTank) {
      for (let i = 0; i < 20; i += 1) {
        sim.step(0.05, makeInput());
      }
      expect(upperTank.y).toBeCloseTo(7 * VOXEL_SIZE, 3);
    }

    // 5. Carried propane clamps in front of walls & hard-material + empty blowtorch/extinguisher toasts fire
    sim.loadMission("west-point-marina", { startPlaying: true });
    sim.setPose(44.6 * VOXEL_SIZE, VOXEL_SIZE, 19.5 * VOXEL_SIZE, Math.PI / 2, 0);
    sim.selectTool("sledgehammer");
    sim.step(0.02, makeInput({ fireJustPressed: true }));
    expect(sim.toastText).toContain("STEEL TOO HARD");

    sim.selectTool("blowtorch");
    sim.toolAmmo.blowtorch = 0;
    sim.step(0.02, makeInput({ fireJustPressed: true, fireHeld: true }));
    expect(sim.toastText).toContain("BLOWTORCH EMPTY");

    sim.selectTool("extinguisher");
    sim.toolAmmo.extinguisher = 0;
    sim.step(0.02, makeInput({ fireJustPressed: true, fireHeld: true }));
    expect(sim.toastText).toContain("EXTINGUISHER EMPTY");

    // 6. Plank Gun aim reach (10m) comfortably bridges the West Point Marina canal gap from back on the pier
    sim.selectTool("plank-gun");
    sim.setPose(30.2 * VOXEL_SIZE, 2 * VOXEL_SIZE, 26.0 * VOXEL_SIZE, Math.PI / 2, 0.85);
    sim.step(0.02, makeInput({ fireJustPressed: true }));
    expect(sim.plankAnchor).not.toBeNull();
    // Aim across the 4.5m canal to the far abutment (~7.1m from eyes > old 6.5m reach, ~5.5m plank length <= 6.5m)
    sim.setPose(30.2 * VOXEL_SIZE, 2 * VOXEL_SIZE, 26.0 * VOXEL_SIZE, Math.PI / 2, 0.22);
    sim.step(0.02, makeInput());
    expect(sim.plankPreviewEnd).not.toBeNull();
    expect(sim.plankPreviewValid).toBe(true);
  });

  it("drains blowtorch and extinguisher fuel accurately at high refresh rates without rounding drift", () => {
    const sim = new TeardownSimulation("lee-chemicals", false);

    // 250 steps * 0.004s = 1.0s at 250 FPS -> blowtorch burns 12 fuel/s
    sim.selectTool("blowtorch");
    for (let i = 0; i < 250; i += 1) {
      sim.step(0.004, makeInput({ fireHeld: true }));
    }
    expect(sim.toolAmmo.blowtorch).toBeCloseTo(88, 2);

    // 300 steps * (1/300)s = 1.0s at 300 FPS -> extinguisher burns 15 fuel/s
    sim.selectTool("extinguisher");
    for (let i = 0; i < 300; i += 1) {
      sim.step(1 / 300, makeInput({ fireHeld: true }));
    }
    expect(sim.toolAmmo.extinguisher).toBeCloseTo(85, 2);
  });

  it("guards step, setPose, setAlarmTime, and input axes against NaN and Infinity", () => {
    const sim = new TeardownSimulation("lee-chemicals", false);
    const baseX = sim.player.x;
    const baseY = sim.player.y;
    const baseZ = sim.player.z;
    const baseYaw = sim.player.yaw;
    const basePitch = sim.player.pitch;
    const baseAlarm = sim.alarmTimeRemaining;

    // Non-finite and negative dt bail out cleanly
    sim.step(Number.NaN, makeInput({ moveX: 1, moveY: -1, lookDeltaYaw: 0.4 }));
    sim.step(-1, makeInput({ moveX: 1, moveY: -1, lookDeltaYaw: 0.4 }));
    sim.step(Number.POSITIVE_INFINITY, makeInput({ moveX: 1, moveY: -1, lookDeltaYaw: 0.4 }));
    expect(sim.elapsedTime).toBe(0);
    expect(sim.player.x).toBe(baseX);
    expect(sim.player.y).toBe(baseY);
    expect(sim.player.z).toBe(baseZ);
    expect(sim.player.yaw).toBe(baseYaw);
    expect(sim.player.pitch).toBe(basePitch);

    // Non-finite input axes/look/slot are sanitized to 0 without poisoning player state
    sim.step(
      0.05,
      makeInput({
        moveX: Number.NaN,
        moveY: Number.POSITIVE_INFINITY,
        lookDeltaYaw: Number.NaN,
        lookDeltaPitch: Number.NEGATIVE_INFINITY,
        cycleToolDelta: Number.NaN,
        directToolSlot: Number.NaN,
      }),
    );
    expect(Number.isFinite(sim.player.x)).toBe(true);
    expect(Number.isFinite(sim.player.y)).toBe(true);
    expect(Number.isFinite(sim.player.z)).toBe(true);
    expect(Number.isFinite(sim.player.yaw)).toBe(true);
    expect(Number.isFinite(sim.player.pitch)).toBe(true);
    expect(sim.selectedTool).toBe("sledgehammer");

    // Non-finite setPose and setAlarmTime leave state finite and intact
    const snapX = sim.player.x;
    const snapY = sim.player.y;
    const snapZ = sim.player.z;
    sim.setPose(
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    );
    expect(sim.player.x).toBe(snapX);
    expect(sim.player.y).toBe(snapY);
    expect(sim.player.z).toBe(snapZ);
    expect(Number.isFinite(sim.player.yaw)).toBe(true);
    expect(Number.isFinite(sim.player.pitch)).toBe(true);

    sim.setAlarmTime(Number.NaN);
    sim.setAlarmTime(Number.POSITIVE_INFINITY);
    expect(sim.alarmTimeRemaining).toBe(baseAlarm);
    sim.setAlarmTime(-5);
    expect(sim.alarmTimeRemaining).toBe(0);

    // Non-finite driving inputs leave vehicle state finite
    expect(sim.enterVehicle()).toBe(true);
    sim.step(
      0.05,
      makeInput({
        moveX: Number.NaN,
        moveY: Number.NEGATIVE_INFINITY,
        lookDeltaYaw: Number.POSITIVE_INFINITY,
      }),
    );
    const veh = sim.activeVehicle;
    expect(veh).not.toBeNull();
    if (veh) {
      expect(Number.isFinite(veh.x)).toBe(true);
      expect(Number.isFinite(veh.z)).toBe(true);
      expect(Number.isFinite(veh.speed)).toBe(true);
      expect(Number.isFinite(veh.yaw)).toBe(true);
    }
  });

  it("blocks sledgehammer and blowtorch from triggering propane tanks through solid walls", () => {
    const sim = new TeardownSimulation("lee-chemicals", false);
    const tank = sim.propaneTanks[0];
    expect(tank).toBeDefined();
    if (!tank) return;

    // Place tank in clear courtyard behind a solid brick wall at gz=52
    sim.world.fillBox(34, 1, 49, 38, 5, 56, VoxelMaterial.Air, 0);
    sim.world.fillBox(34, 1, 52, 38, 4, 52, VoxelMaterial.Concrete, 12);
    tank.x = 36.5 * VOXEL_SIZE;
    tank.y = VOXEL_SIZE;
    tank.z = 51.0 * VOXEL_SIZE;
    tank.exploded = false;
    tank.fuseTimer = 0;

    // Stand 2.1m away on the opposite side of the wall facing the tank directly (-Z)
    sim.setPose(36.5 * VOXEL_SIZE, VOXEL_SIZE, 53.8 * VOXEL_SIZE, Math.PI, 0.44);

    // Sledgehammer hits the wall, NOT the propane tank behind it
    sim.selectTool("sledgehammer");
    sim.step(0.02, makeInput({ fireJustPressed: true }));
    expect(tank.exploded).toBe(false);

    // Blowtorch hits the wall, NOT the propane tank behind it
    sim.selectTool("blowtorch");
    for (let i = 0; i < 4; i += 1) {
      sim.step(0.05, makeInput({ fireHeld: true }));
    }
    expect(tank.fuseTimer).toBe(0);
    expect(tank.exploded).toBe(false);

    // Once the wall is cleared, blowtorch ignites and sledgehammer detonates (clearing fuseTimer)
    sim.world.fillBox(34, 1, 52, 38, 4, 52, VoxelMaterial.Air, 0);
    for (let i = 0; i < 4; i += 1) {
      sim.step(0.05, makeInput({ fireHeld: true }));
    }
    expect(tank.fuseTimer).toBeGreaterThan(0);

    sim.selectTool("sledgehammer");
    sim.step(0.02, makeInput({ fireJustPressed: true }));
    expect(tank.exploded).toBe(true);
    expect(tank.fuseTimer).toBe(0);
  });

  it("accumulates chain-detonation counts in detonateAt and caps active thrown pipe bombs at 16", () => {
    const sim = new TeardownSimulation("lee-chemicals", false);

    // Build two separate brick clusters 4.5m apart with a propane tank next to cluster 2
    sim.world.fillBox(30, 1, 46, 44, 5, 58, VoxelMaterial.Air, 0);
    sim.world.fillBox(34, 1, 52, 35, 3, 53, VoxelMaterial.Brick, 9);
    sim.world.fillBox(40, 1, 52, 41, 3, 53, VoxelMaterial.Brick, 9);

    const tank = sim.propaneTanks[0];
    expect(tank).toBeDefined();
    if (!tank) return;
    tank.x = 39.0 * VOXEL_SIZE;
    tank.y = VOXEL_SIZE;
    tank.z = 52.5 * VOXEL_SIZE;
    tank.exploded = false;
    tank.carried = false;

    // Blast centered on cluster 1 (radius 2.0 -> chain radius 3.8m reaches tank 3.0m away -> tank blasts cluster 2)
    const beforeDemolished = sim.demolishedVoxels;
    const totalBroken = sim.detonateAt(
      { x: 35.0 * VOXEL_SIZE, y: 2.0 * VOXEL_SIZE, z: 52.5 * VOXEL_SIZE },
      2.0,
      5,
    );
    expect(tank.exploded).toBe(true);
    expect(totalBroken).toBe(sim.demolishedVoxels - beforeDemolished);
    expect(totalBroken).toBeGreaterThan(12);

    // Sandbox pipe-bomb cap: throwing >16 live bombs caps bombs.length at 16
    sim.setSandbox(true);
    for (let i = 0; i < 20; i += 1) {
      sim.selectTool("sledgehammer");
      sim.selectTool("pipe-bomb");
      sim.step(0.01, makeInput({ fireJustPressed: true }));
    }
    expect(sim.bombs.length).toBe(16);
    expect(sim.toastText).toContain("MAX ACTIVE PIPE BOMBS");
  });
});
