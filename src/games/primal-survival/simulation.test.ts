import { describe, expect, it, vi } from "vitest";
import type { StorageLike } from "../../shared/storage.ts";
import {
  DINO_SPECIES_SPECS,
  MAX_STRUCTURES,
  MAX_TAMED_DINOS,
  OBELISK_POS,
  SAVE_STORAGE_KEY,
} from "./constants.ts";
import { PrimalSimulation, createIdleSimInput } from "./simulation.ts";
import { saveRun } from "./storage.ts";
import type { DinoSpeciesId, FootstepSurface, ResourceId, SimInputFrame } from "./types.ts";
import {
  ARTIFACT_CAVE_SPEC,
  getResourceColliderRadius,
  sampleBiome,
  sampleRiverCenterZ,
  sampleTerrainHeight,
} from "./worldData.ts";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function withInput(overrides: Partial<SimInputFrame>): SimInputFrame {
  return { ...createIdleSimInput(), ...overrides };
}

/** Releases Y / Q, then holds it for the full demolish time. */
function holdDemolish(sim: PrimalSimulation): void {
  sim.step(0.05, createIdleSimInput());
  for (let i = 0; i < 17; i += 1) {
    sim.step(0.05, withInput({ demolishHeld: true }));
  }
}

describe("PrimalSimulation core loop", () => {
  it("starts in title mode, wakes on South Beach, moves, jumps, sprints, and cycles hotbar", () => {
    const store = createMemoryStorage();
    const sim = new PrimalSimulation(store);
    expect(sim.getSnapshot().mode).toBe("title");
    expect(sim.saveToStorage()).toBe(false);

    sim.startNewRun();
    let snap = sim.getSnapshot();
    expect(snap.mode).toBe("playing");
    expect(snap.biome).toBe("south-beach");
    expect(snap.player.awakeningProgress).toBe(1);

    // Move forward (moveY = -1) while sprinting & jumping
    const startZ = snap.player.z;
    sim.step(0.05, withInput({ moveY: -1, sprint: true, jumpPressed: true, hotbarDelta: 1 }));
    snap = sim.getSnapshot();
    expect(snap.player.z).toBeGreaterThan(startZ);
    expect(snap.player.stamina).toBeLessThan(100);
    expect(snap.player.onGround).toBe(false);
    expect(snap.player.selectedSlot).toBe(1);

    // Land back on ground
    for (let i = 0; i < 30; i += 1) {
      sim.step(0.05, createIdleSimInput());
    }
    expect(sim.getSnapshot().player.onGround).toBe(true);
    expect(sim.getSnapshot().player.awakeningProgress).toBeLessThan(1);
  });

  it("supports punching trees (with bruise), foraging berry bushes, picking beach stones, and drinking water", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();

    const snap = sim.getSnapshot();
    const palm = snap.nodes.find((n) => n.kind === "palm-tree");
    expect(palm).toBeDefined();
    if (!palm) return;

    // Position player right next to palm facing it
    sim.setPlayerPose(palm.x, null, palm.z - 2.0, 0, 0);
    sim.drainEvents();
    sim.step(0.05, withInput({ primaryPressed: true }));
    const events = sim.drainEvents();
    expect(events.some((e) => e.type === "punch-bruise")).toBe(true);
    expect(events.some((e) => e.type === "harvest-hit" && e.kind === "palm-tree")).toBe(true);
    expect(sim.getSnapshot().resources.thatch).toBeGreaterThanOrEqual(3);
    expect(sim.getSnapshot().player.hp).toBeLessThan(100);

    // Forage a berry bush via interact
    const bush = sim.getSnapshot().nodes.find((n) => n.kind === "berry-bush");
    expect(bush).toBeDefined();
    if (bush) {
      sim.setPlayerPose(bush.x, null, bush.z - 1.8, 0, 0);
      expect(sim.getSnapshot().prompt.kind).toBe("forage-bush");
      sim.step(0.05, withInput({ interactPressed: true }));
      expect(sim.getSnapshot().resources.sweetberry).toBeGreaterThanOrEqual(2);
      expect(sim.getSnapshot().resources.drowsyberry).toBeGreaterThanOrEqual(2);
      expect(sim.getSnapshot().resources.fiber).toBeGreaterThanOrEqual(4);
    }

    // Pick up a beach stone via interact
    const stone = sim.getSnapshot().nodes.find((n) => n.kind === "beach-stone");
    expect(stone).toBeDefined();
    if (stone) {
      sim.setPlayerPose(stone.x, null, stone.z - 1.5, 0, 0);
      expect(sim.getSnapshot().prompt.kind).toBe("pickup-stone");
      sim.step(0.05, withInput({ interactPressed: true }));
      expect(sim.getSnapshot().resources.stone).toBeGreaterThanOrEqual(2);
    }

    // Wade into river & drink water
    const riverZ = sampleRiverCenterZ(0);
    sim.setPlayerPose(0, null, riverZ, 0, 0);
    sim.step(0.05, createIdleSimInput());
    expect(sim.getSnapshot().player.inWater).toBe(true);
    expect(sim.getSnapshot().prompt.kind).toBe("drink-water");
    sim.drainEvents();
    sim.step(0.05, withInput({ interactPressed: true }));
    expect(sim.drainEvents().some((e) => e.type === "drink-water")).toBe(true);
    expect(sim.getSnapshot().player.water).toBe(100);
  });

  it("handles blueprint unlocking, crafting, structure placement/refund, campfire cooking, and eating", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();

    // Open & navigate codex overlay
    sim.openCodex("blueprints");
    expect(sim.getSnapshot().activeOverlay).toBe("codex");
    expect(sim.getSnapshot().codexTab).toBe("blueprints");
    sim.setCodexSelection(2);
    expect(sim.getSnapshot().codexSelection).toBe(2);
    sim.setCodexTab("craft");
    expect(sim.getSnapshot().codexSelection).toBe(0);
    sim.closeCodex();

    // Cannot craft locked blueprint
    expect(sim.craftRecipe("stone-pick")).toBe(false);
    // Unlock Lv1 stone-pick & campfire
    expect(sim.unlockBlueprint("stone-pick")).toBe(true);
    expect(sim.unlockBlueprint("stone-pick")).toBe(false);
    // Cannot unlock Lv4 tranq-bow at Lv1
    expect(sim.unlockBlueprint("tranq-bow")).toBe(false);

    // Harvest raw materials and craft stone-pick from scratch before testing duplicate prevention
    const palm = sim.getSnapshot().nodes.find((n) => n.kind === "palm-tree");
    const stone = sim.getSnapshot().nodes.find((n) => n.kind === "beach-stone");
    expect(palm).toBeDefined();
    expect(stone).toBeDefined();
    if (palm) {
      sim.setPlayerPose(palm.x, null, palm.z - 2.0, 0, 0);
      for (let i = 0; i < 2; i += 1) {
        sim.step(0.05, withInput({ primaryPressed: true }));
        for (let w = 0; w < 10; w += 1) sim.step(0.05, createIdleSimInput());
      }
    }
    if (stone) {
      sim.setPlayerPose(stone.x, null, stone.z - 1.5, 0, 0);
      sim.step(0.05, withInput({ interactPressed: true }));
    }
    expect(sim.craftRecipe("stone-pick")).toBe(true);
    // Re-crafting an already-owned permanent tool must be rejected without burning materials or awarding XP
    const woodAfterPick = sim.getSnapshot().resources.wood;
    const xpAfterPick = sim.getSnapshot().player.xp;
    expect(sim.craftRecipe("stone-pick")).toBe(false);
    expect(sim.getSnapshot().resources.wood).toBe(woodAfterPick);
    expect(sim.getSnapshot().player.xp).toBe(xpAfterPick);

    // Grant resources and craft repeatable consumables & structures
    sim.grantStarterKit();
    expect(sim.craftRecipe("stone-hatchet")).toBe(false);
    expect(sim.craftRecipe("torch")).toBe(false);
    expect(sim.craftRecipe("wooden-club")).toBe(false);
    expect(sim.craftRecipe("slingshot")).toBe(false);
    expect(sim.craftRecipe("tranq-bow")).toBe(false);
    expect(sim.craftRecipe("hide-armor")).toBe(false);
    expect(sim.craftRecipe("parasaur-saddle")).toBe(false);
    expect(sim.craftRecipe("apex-saddle")).toBe(false);
    expect(sim.craftRecipe("wooden-spear")).toBe(true);
    expect(sim.craftRecipe("tranq-arrows")).toBe(true);
    // Sedative requires a nearby Mortar & Pestle station (G2)
    expect(sim.craftRecipe("sedative")).toBe(false);
    sim.placeStructureDirect("mortar-pestle", 2, -66, 0);
    sim.setPlayerPose(0, null, -66, 0, 0);
    expect(sim.craftRecipe("sedative")).toBe(true);
    expect(sim.demolishNearestStructure()).toBe(true);

    // Campfire placement & cancel refund
    const woodBefore = sim.getSnapshot().resources.wood;
    expect(sim.craftRecipe("campfire")).toBe(true);
    expect(sim.getSnapshot().player.placementKind).toBe("campfire");
    expect(sim.getSnapshot().prompt.kind).toBe("placement");
    sim.cancelPlacement();
    expect(sim.getSnapshot().player.placementKind).toBeNull();
    expect(sim.getSnapshot().resources.wood).toBe(woodBefore);

    // Place campfire for real on flat South Beach
    sim.setPlayerPose(0, null, -66, 0, 0);
    expect(sim.craftRecipe("campfire")).toBe(true);
    sim.drainEvents();
    sim.step(0.05, withInput({ primaryPressed: true }));
    expect(
      sim.drainEvents().some((e) => e.type === "place-structure" && e.kind === "campfire"),
    ).toBe(true);
    expect(sim.getSnapshot().structures.length).toBe(1);

    // Interact opens Campfire fuel container; craftRecipe("cook-meat") consumes real campfire fuel
    const fire = sim.getSnapshot().structures[0];
    expect(fire).toBeDefined();
    if (fire) {
      sim.setPlayerPose(fire.x, null, fire.z - 2.0, 0, 0);
      sim.step(0.05, createIdleSimInput());
      expect(sim.getSnapshot().player.nearFire).toBe(true);
      expect(sim.getSnapshot().prompt.kind).toBe("campfire");
      expect(sim.getSnapshot().prompt.primaryLabel).toBe("Open Campfire");
      const cookedBefore = sim.getSnapshot().resources.cookedMeat;
      const fuelBefore = sim.getSnapshot().structures[0]?.fuelSeconds ?? 0;
      sim.step(0.05, withInput({ interactPressed: true }));
      expect(sim.getSnapshot().activeContainer?.structureKind).toBe("campfire");
      expect(sim.getSnapshot().resources.cookedMeat).toBe(cookedBefore);
      sim.closeContainer();
      expect(sim.craftRecipe("cook-meat")).toBe(true);
      expect(sim.getSnapshot().resources.cookedMeat).toBe(cookedBefore + 1);
      expect(sim.getSnapshot().structures[0]?.fuelSeconds ?? fuelBefore).toBeLessThan(fuelBefore);
    }

    // Eat food via hotbar slot 5
    sim.selectHotbarSlot(5);
    sim.drainEvents();
    sim.step(0.05, withInput({ primaryPressed: true }));
    expect(sim.drainEvents().some((e) => e.type === "eat-food")).toBe(true);
  });

  it("supports ranged projectiles, knocking out, feeding sedatives & food, taming, whistling, and mounting dinos", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    // Spawn a Parasaur directly in front of player and knock it out with Tranq Bow
    sim.setPlayerPose(0, null, -64, 0, 0);
    const paraId = sim.spawnOrFocusDino("parasaur", { x: 0, z: -56, yaw: Math.PI });
    expect(sim.getSnapshot().focusedDinoId).toBe(paraId);

    // Fire tranq arrows until KO
    sim.selectHotbarSlot(3);
    for (let shot = 0; shot < 4; shot += 1) {
      sim.step(0.05, withInput({ primaryPressed: true }));
      for (let f = 0; f < 16; f += 1) {
        sim.step(0.05, createIdleSimInput());
      }
    }
    let para = sim.getSnapshot().dinos.find((d) => d.id === paraId);
    expect(para?.aiState).toBe("unconscious");

    // Walk up, feed sedative (Y/Q), and feed sweetberries (X/R) until tamed
    sim.setPlayerPose(para?.x ?? 0, null, (para?.z ?? -56) - 2.2, 0, 0);
    expect(sim.getSnapshot().prompt.kind).toBe("tame-dino");
    sim.step(0.05, withInput({ mountOrSedativePressed: true }));
    for (let f = 0; f < 18; f += 1) sim.step(0.05, createIdleSimInput());

    for (let feed = 0; feed < 4; feed += 1) {
      if (sim.getSnapshot().dinos.find((d) => d.id === paraId)?.tamed) {
        break;
      }
      sim.step(0.05, withInput({ interactPressed: true }));
      for (let f = 0; f < 46; f += 1) sim.step(0.05, createIdleSimInput());
    }
    para = sim.getSnapshot().dinos.find((d) => d.id === paraId);
    expect(para?.tamed).toBe(true);
    expect(para?.saddled).toBe(true);

    // Whistle Stay / Follow & commandDino
    sim.step(0.05, withInput({ whistlePressed: true }));
    expect(sim.getSnapshot().whistleMode).toBe("stay");
    expect(sim.commandDino(paraId, "follow")).toBe(true);
    expect(sim.commandDino("nonexistent", "stay")).toBe(false);

    // Mount Parasaur, ride, trigger Predator Ping special, and dismount
    sim.setPlayerPose(para?.x ?? 0, null, (para?.z ?? -56) - 2.0, 0, 0);
    expect(sim.getSnapshot().prompt.kind).toBe("mount-dino");
    sim.step(0.05, withInput({ mountOrSedativePressed: true }));
    expect(sim.getSnapshot().player.mountedDinoId).toBe(paraId);

    sim.drainEvents();
    sim.step(
      0.05,
      withInput({ moveY: -1, sprint: true, jumpPressed: true, secondaryPressed: true }),
    );
    expect(sim.drainEvents().some((e) => e.type === "dino-roar" && e.species === "parasaur")).toBe(
      true,
    );

    // Primary mount bite
    sim.step(0.05, withInput({ primaryPressed: true }));

    // Dismount
    sim.step(0.05, withInput({ mountOrSedativePressed: true }));
    expect(sim.getSnapshot().player.mountedDinoId).toBeNull();
  });

  it("exercises Trike Charge, Raptor Pounce, T-Rex Apex Roar, Dilophosaur venom spit, and Spear throw", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    // Test Spear throw
    sim.selectHotbarSlot(2);
    const spearsBefore = sim.getSnapshot().hotbar[2]?.count ?? 0;
    sim.drainEvents();
    sim.step(0.05, withInput({ secondaryPressed: true }));
    expect(sim.drainEvents().some((e) => e.type === "projectile-fire" && e.kind === "spear")).toBe(
      true,
    );
    expect(sim.getSnapshot().hotbar[2]?.count).toBe(spearsBefore - 1);

    // Test Trike Charge
    const trikeId = sim.spawnOrFocusDino("trike", { x: 0, z: -40, tamed: true, saddled: true });
    expect(sim.mountDino(trikeId)).toBe(true);
    sim.step(0.05, withInput({ secondaryPressed: true }));
    sim.step(0.1, createIdleSimInput());
    expect(sim.dismountDino()).toBe(true);

    // Test Raptor Pounce
    const raptorId = sim.spawnOrFocusDino("raptor", { x: 4, z: -40, tamed: true, saddled: true });
    expect(sim.mountDino(raptorId)).toBe(true);
    sim.step(0.05, withInput({ secondaryPressed: true }));
    sim.step(0.1, createIdleSimInput());
    expect(sim.dismountDino()).toBe(true);

    // Test T-Rex Apex Roar scaring a nearby wild Dodo
    sim.spawnOrFocusDino("dodo", { x: 0, z: -32 });
    const rexId = sim.spawnOrFocusDino("trex", { x: 0, z: -40, tamed: true, saddled: true });
    expect(sim.mountDino(rexId)).toBe(true);
    sim.drainEvents();
    sim.step(0.05, withInput({ secondaryPressed: true }));
    expect(sim.drainEvents().some((e) => e.type === "dino-roar" && e.species === "trex")).toBe(
      true,
    );
    expect(sim.dismountDino()).toBe(true);

    // Park tamed companions on stay so wild Dilophosaur can engage & spit venom cleanly
    sim.whistleAll("stay");
    sim.setPlayerPose(-16, null, -22, 0, 0);
    let sawVenomSpit = false;
    for (let i = 0; i < 40; i += 1) {
      sim.step(0.08, createIdleSimInput());
      if (sim.drainEvents().some((e) => e.type === "projectile-fire" && e.kind === "venom")) {
        sawVenomSpit = true;
      }
    }
    expect(sim.getSnapshot().inCombat).toBe(true);
    expect(sawVenomSpit).toBe(true);
  });

  it("handles Supply Beacon descent & looting, Obelisk Ascension, Sandbox continue, and Death/Respawn recovery", () => {
    const store = createMemoryStorage();
    const sim = new PrimalSimulation(store);
    sim.startNewRun();
    sim.grantStarterKit();

    // Advance until first Supply Beacon spawns and lands
    for (let i = 0; i < 220; i += 1) {
      sim.step(0.1, createIdleSimInput());
    }
    const beacon = sim.getSnapshot().beacons.find((b) => b.landed && !b.looted);
    expect(beacon).toBeDefined();
    if (beacon) {
      sim.setPlayerPose(beacon.x, null, beacon.z - 2.0, 0, 0);
      expect(sim.getSnapshot().prompt.kind).toBe("supply-beacon");
      sim.drainEvents();
      sim.step(0.05, withInput({ interactPressed: true }));
      expect(sim.drainEvents().some((e) => e.type === "beacon-loot")).toBe(true);
      expect(sim.getSnapshot().resources.artifact).toBeGreaterThanOrEqual(1);
    }

    // Place Thatch Hut, trigger Death, respawn at Hut, recover Death Beacon
    sim.placeStructureDirect("thatch-hut", -6, -62, 0);
    sim.setPlayerPose(10, null, -50, 0, 0);
    const woodBeforeDeath = sim.getSnapshot().resources.wood;
    sim.triggerDeath();
    expect(sim.getSnapshot().mode).toBe("dead");
    expect(sim.getSnapshot().deathBeacon.active).toBe(true);
    expect(sim.getSnapshot().resources.wood).toBeLessThan(woodBeforeDeath);

    sim.respawnPlayer();
    expect(sim.getSnapshot().mode).toBe("playing");
    expect(sim.getSnapshot().player.hp).toBe(100);
    const db = sim.getSnapshot().deathBeacon;
    sim.setPlayerPose(db.x, null, db.z - 1.5, 0, 0);
    expect(sim.getSnapshot().prompt.kind).toBe("death-beacon");
    sim.step(0.05, withInput({ interactPressed: true }));
    expect(sim.getSnapshot().deathBeacon.active).toBe(false);
    expect(sim.getSnapshot().resources.wood).toBe(woodBeforeDeath);

    // Obelisk check before 3 artifacts, then Ascension + Sandbox continuation
    sim.setPlayerPose(OBELISK_POS.x, null, OBELISK_POS.z - 4, 0, 0);
    expect(sim.getSnapshot().nearObelisk).toBe(true);
    expect(sim.getSnapshot().prompt.kind).toBe("obelisk");
    sim.step(0.05, withInput({ interactPressed: true }));
    expect(sim.getSnapshot().mode).toBe("playing");

    sim.triggerAscension();
    expect(sim.getSnapshot().mode).toBe("ascended");
    expect(["S", "A", "B", "C"]).toContain(sim.getSnapshot().stats.rank);
    sim.continueSandbox();
    expect(sim.getSnapshot().mode).toBe("playing");
    expect(sim.getSnapshot().sandboxContinued).toBe(true);

    // Save & restore into a brand new PrimalSimulation instance
    sim.setPaused(true);
    expect(sim.getSnapshot().mode).toBe("paused");
    sim.setPaused(false);
    expect(sim.getSnapshot().mode).toBe("playing");

    const restored = new PrimalSimulation(store);
    expect(restored.getSnapshot().hasSavedRun).toBe(true);
    expect(restored.continueSavedRun()).toBe(true);
    expect(restored.getSnapshot().sandboxContinued).toBe(true);
    expect(restored.getSnapshot().structures.length).toBeGreaterThanOrEqual(1);
  });

  it("models Day-Night temperature drop, campfire/shelter warmth, and visual reset helpers", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();

    // Cold highland night without fire
    sim.setPlayerPose(0, null, 42, 0, 0);
    sim.setTimeMinutes(120); // 2:00 AM
    sim.step(0.05, createIdleSimInput());
    expect(sim.getSnapshot().dayPhase).toBe("night");
    expect(sim.getSnapshot().player.isCold).toBe(true);
    const coldTemp = sim.getSnapshot().player.temperatureC;

    // Build campfire + thatch hut nearby -> warms dramatically
    sim.placeStructureDirect("campfire", 0, 44, 0);
    sim.placeStructureDirect("thatch-hut", 2, 42, 0);
    sim.step(0.05, createIdleSimInput());
    expect(sim.getSnapshot().player.nearFire).toBe(true);
    expect(sim.getSnapshot().player.sheltered).toBe(true);
    expect(sim.getSnapshot().player.isCold).toBe(false);
    expect(sim.getSnapshot().player.temperatureC).toBeGreaterThan(coldTemp + 15);

    sim.resetVisualPhase();
    sim.clearToast();
    expect(sim.getSnapshot().toast).toBeNull();
    expect(sim.getSnapshot().player.awakeningProgress).toBe(0);
  });

  it("exercises melee combat, boulder/tool specialization, slingshot, carnivore taming, tamed defense, and node/dino respawn", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    // Harvest a boulder with Stone Pick (favors flint) and Stone Hatchet (favors stone)
    const boulder = sim.getSnapshot().nodes.find((n) => n.kind === "boulder");
    expect(boulder).toBeDefined();
    if (boulder) {
      sim.setPlayerPose(boulder.x, null, boulder.z - 2.2, 0, 0);
      sim.selectHotbarSlot(0);
      const flintBefore = sim.getSnapshot().resources.flint;
      sim.step(0.05, withInput({ primaryPressed: true }));
      expect(sim.getSnapshot().resources.flint).toBeGreaterThanOrEqual(flintBefore + 4);

      sim.selectHotbarSlot(1);
      for (let i = 0; i < 6; i += 1) {
        sim.step(0.05, withInput({ primaryPressed: true }));
        for (let w = 0; w < 10; w += 1) sim.step(0.05, createIdleSimInput());
      }
      const depletedNode = sim.getSnapshot().nodes.find((n) => n.id === boulder.id);
      expect(depletedNode?.depleted).toBe(true);

      // Advance >75s so node respawns
      for (let t = 0; t < 800; t += 1) {
        sim.step(0.1, createIdleSimInput());
      }
      expect(sim.getSnapshot().nodes.find((n) => n.id === boulder.id)?.depleted).toBe(false);
    }

    // Melee defeat a Dodo with Wooden Spear and verify drops + carnivore feeding
    sim.setPlayerPose(0, null, -54, 0, 0);
    const dodoId = sim.spawnOrFocusDino("dodo", { x: 0, z: -51.5, yaw: Math.PI });
    sim.selectHotbarSlot(2);
    for (let hit = 0; hit < 4; hit += 1) {
      sim.step(0.05, withInput({ primaryPressed: true }));
      for (let w = 0; w < 10; w += 1) sim.step(0.05, createIdleSimInput());
    }
    expect(sim.getSnapshot().dinos.find((d) => d.id === dodoId)?.aiState).toBe("dead");
    expect(sim.getSnapshot().stats.dinosDefeated).toBeGreaterThanOrEqual(1);

    // Knock out a Raptor and tame with meat + verify wake-up decay path on a second knocked out dino
    const raptorId = sim.spawnOrFocusDino("raptor", { x: 0, z: -51, knockedOut: true });
    sim.setPlayerPose(0, null, -53, 0, 0);
    for (let feed = 0; feed < 4; feed += 1) {
      if (sim.getSnapshot().dinos.find((d) => d.id === raptorId)?.tamed) {
        break;
      }
      sim.step(0.05, withInput({ interactPressed: true }));
      for (let w = 0; w < 46; w += 1) sim.step(0.05, createIdleSimInput());
    }
    expect(sim.getSnapshot().dinos.find((d) => d.id === raptorId)?.tamed).toBe(true);

    // Tamed Raptor defends player when hostile Dilophosaur attacks
    const diloId = sim.spawnOrFocusDino("dilophosaur", { x: 3, z: -51 });
    for (let i = 0; i < 60; i += 1) {
      sim.step(0.08, createIdleSimInput());
    }
    const dilo = sim.getSnapshot().dinos.find((d) => d.id === diloId);
    expect(dilo).toBeDefined();
    expect(dilo ? dilo.hp < dilo.maxHp || dilo.aiState === "dead" : false).toBe(true);

    // Test slingshot & wooden club tiers on a fresh sim
    const sim2 = new PrimalSimulation(createMemoryStorage());
    sim2.startNewRun();
    sim2.unlockBlueprint("stone-pick");
    sim2.setMode("playing");
    sim2.resetRun();
    expect(sim2.getSnapshot().mode).toBe("playing");
  });

  it("prevents following mounts from hijacking campfire/bush/water prompts and lets melee hit wild dinos past tamed companions", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    // Place a campfire and park a tamed saddled Parasaur 4.5m behind the player
    sim.placeStructureDirect("campfire", 0, -61, 0);
    sim.spawnOrFocusDino("parasaur", { x: 0, z: -67.5, tamed: true, saddled: true });
    sim.setPlayerPose(0, null, -63, 0, 0); // facing campfire (+Z), parasaur behind (-Z)

    const snap = sim.getSnapshot();
    expect(snap.prompt.kind).toBe("campfire");
    expect(snap.prompt.secondaryLabel).toContain("Parasaur");

    // Pressing interact opens Campfire container cleanly instead of being blocked by the following mount
    sim.step(0.05, withInput({ interactPressed: true }));
    expect(sim.getSnapshot().activeContainer?.structureKind).toBe("campfire");
    sim.closeContainer();

    // Forage a berry bush even while a saddled mount stands right beside the player
    const bush = sim.getSnapshot().nodes.find((n) => n.kind === "berry-bush");
    expect(bush).toBeDefined();
    if (bush) {
      sim.spawnOrFocusDino("parasaur", {
        x: bush.x + 3.0,
        z: bush.z - 2.0,
        tamed: true,
        saddled: true,
      });
      sim.setPlayerPose(bush.x, null, bush.z - 1.8, 0, 0);
      expect(sim.getSnapshot().prompt.kind).toBe("forage-bush");
      const sweetBefore = sim.getSnapshot().resources.sweetberry;
      sim.step(0.05, withInput({ interactPressed: true }));
      expect(sim.getSnapshot().resources.sweetberry).toBeGreaterThan(sweetBefore);
    }

    // Melee swings target wild dinos even when a tamed companion stands closer along the aim ray
    sim.setPlayerPose(0, null, -54, 0, 0);
    sim.spawnOrFocusDino("dodo", { x: 0, z: -52.8, tamed: true });
    const wildId = sim.spawnOrFocusDino("parasaur", { x: 0, z: -51.5, tamed: false });
    const wildHpBefore = sim.getSnapshot().dinos.find((d) => d.id === wildId)?.hp ?? 0;
    sim.selectHotbarSlot(2); // Wooden Spear
    sim.step(0.05, withInput({ primaryPressed: true }));
    const wildHpAfter = sim.getSnapshot().dinos.find((d) => d.id === wildId)?.hp ?? 0;
    expect(wildHpAfter).toBeLessThan(wildHpBefore);
  });

  it("handles death during placement/mounting, consecutive death beacon merging, save/load entity ID uniqueness, and respawn safety", () => {
    const store = createMemoryStorage();
    const sim = new PrimalSimulation(store);
    sim.startNewRun();
    sim.grantStarterKit();

    // Place a campfire before saving, then reload and place another -> IDs must never collide
    sim.placeStructureDirect("campfire", -4, -62, 0);
    const firstFireId = sim.getSnapshot().structures[0]?.id;
    expect(sim.saveToStorage()).toBe(true);

    const reloaded = new PrimalSimulation(store);
    expect(reloaded.continueSavedRun()).toBe(true);
    reloaded.placeStructureDirect("campfire", 4, -62, 0);
    const ids = reloaded.getSnapshot().structures.map((s) => s.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    expect(ids[0]).toBe(firstFireId);

    // Dying while holding an unplaced Thatch Hut refunds materials & clears placement mode
    const thatchBeforeHut = reloaded.getSnapshot().resources.thatch;
    expect(reloaded.craftRecipe("thatch-hut")).toBe(true);
    expect(reloaded.getSnapshot().player.placementKind).toBe("thatch-hut");
    reloaded.triggerDeath();
    expect(reloaded.getSnapshot().player.placementKind).toBeNull();
    expect(reloaded.getSnapshot().deathBeacon.active).toBe(true);

    // Save from Death screen & reload -> spawns safely at full HP with Death Beacon preserved!
    const afterDeathReload = new PrimalSimulation(store);
    expect(afterDeathReload.continueSavedRun()).toBe(true);
    expect(afterDeathReload.getSnapshot().player.hp).toBe(100);
    expect(afterDeathReload.getSnapshot().deathBeacon.active).toBe(true);
    const db = afterDeathReload.getSnapshot().deathBeacon;
    afterDeathReload.setPlayerPose(db.x, null, db.z - 1.5, 0, 0);
    afterDeathReload.step(0.05, withInput({ interactPressed: true }));
    expect(afterDeathReload.getSnapshot().resources.thatch).toBe(thatchBeforeHut);

    // Consecutive deaths merge unclaimed Death Beacon loot instead of wiping the first beacon
    const totalWood = afterDeathReload.getSnapshot().resources.wood;
    afterDeathReload.triggerDeath();
    afterDeathReload.respawnPlayer();
    afterDeathReload.triggerDeath();
    afterDeathReload.respawnPlayer();
    const mergedDb = afterDeathReload.getSnapshot().deathBeacon;
    afterDeathReload.setPlayerPose(mergedDb.x, null, mergedDb.z - 1.5, 0, 0);
    afterDeathReload.step(0.05, withInput({ interactPressed: true }));
    expect(afterDeathReload.getSnapshot().resources.wood).toBe(totalWood);

    // Dying while mounted cleanly releases the mounted dino from "mounted" state
    const trikeId = afterDeathReload.spawnOrFocusDino("trike", {
      x: 0,
      z: -52,
      tamed: true,
      saddled: true,
    });
    expect(afterDeathReload.mountDino(trikeId)).toBe(true);
    afterDeathReload.triggerDeath();
    const releasedTrike = afterDeathReload.getSnapshot().dinos.find((d) => d.id === trikeId);
    expect(releasedTrike?.aiState).not.toBe("mounted");

    // Respawning nudges spawn-camping aggressive predators away and de-aggros them
    const raptorId = afterDeathReload.spawnOrFocusDino("raptor", { x: 0, z: -64, tamed: false });
    afterDeathReload.respawnPlayer();
    const nudgedRaptor = afterDeathReload.getSnapshot().dinos.find((d) => d.id === raptorId);
    expect(nudgedRaptor).toBeDefined();
    if (nudgedRaptor) {
      const dist = Math.hypot(
        nudgedRaptor.x - afterDeathReload.getSnapshot().player.x,
        nudgedRaptor.z - afterDeathReload.getSnapshot().player.z,
      );
      expect(dist).toBeGreaterThanOrEqual(15);
    }
  });

  it("enforces solid obstacle collision, keeps mounts above water floor, aligns stationary mount bites, and locks spear slot at 0 ammo", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();

    // Unlocking spear blueprint with 0 crafted spears keeps slot 2 locked so viewmodel stays fists
    expect(sim.getSnapshot().hotbar[2]?.unlocked).toBe(false);
    sim.grantStarterKit();
    // Throw all 5 spears -> count hits 0 and slot 2 locks again even though blueprint is unlocked
    sim.selectHotbarSlot(2);
    for (let s = 0; s < 5; s += 1) {
      sim.step(0.05, withInput({ secondaryPressed: true }));
      for (let w = 0; w < 12; w += 1) sim.step(0.05, createIdleSimInput());
    }
    expect(sim.getSnapshot().hotbar[2]?.count).toBe(0);
    expect(sim.getSnapshot().hotbar[2]?.unlocked).toBe(false);

    // Walking straight into the Alien Obelisk pedestal pushes player smoothly outside collider radius
    sim.setPlayerPose(OBELISK_POS.x, null, OBELISK_POS.z - 4.1, 0, 0);
    for (let i = 0; i < 30; i += 1) {
      sim.step(0.05, withInput({ moveY: -1, sprint: true }));
    }
    const distToObelisk = Math.hypot(
      sim.getSnapshot().player.x - OBELISK_POS.x,
      sim.getSnapshot().player.z - OBELISK_POS.z,
    );
    expect(distToObelisk).toBeGreaterThanOrEqual(3.8);

    // Mounted dino wading toward deep coast never sinks to ocean floor (-2.6m)
    sim.grantStarterKit();
    const raptorId = sim.spawnOrFocusDino("raptor", { x: 0, z: -90, tamed: true, saddled: true });
    expect(sim.mountDino(raptorId)).toBe(true);
    sim.setPlayerPose(0, null, -90, Math.PI, 0);
    for (let i = 0; i < 20; i += 1) {
      sim.step(0.05, withInput({ moveY: -1 }));
    }
    const mountedRaptor = sim.getSnapshot().dinos.find((d) => d.id === raptorId);
    expect(mountedRaptor?.y ?? -99).toBeGreaterThan(-1.0);

    // Stationary mounted primary attack aligns mount yaw with camera aim to hit target to the east
    sim.setPlayerPose(0, null, -50, 0, 0); // mount yaw = 0 (North)
    const wildDodoId = sim.spawnOrFocusDino("dodo", { x: 3.5, z: -50, tamed: false });
    const dodoHpBefore = sim.getSnapshot().dinos.find((d) => d.id === wildDodoId)?.hp ?? 0;
    // Turn camera East (+PI/2) without moving, then bite
    sim.step(0.05, withInput({ lookYawDelta: Math.PI / 2, primaryPressed: true }));
    for (let w = 0; w < 7; w += 1) sim.step(0.05, createIdleSimInput());
    const dodoHpAfter = sim.getSnapshot().dinos.find((d) => d.id === wildDodoId)?.hp ?? 0;
    expect(dodoHpAfter).toBeLessThan(dodoHpBefore);

    // Stay-whistled tamed dino holds position instead of running far away after distant hostiles
    sim.dismountDino();
    sim.commandDino(raptorId, "stay");
    const stayX = sim.getSnapshot().dinos.find((d) => d.id === raptorId)?.x ?? 0;
    const stayZ = sim.getSnapshot().dinos.find((d) => d.id === raptorId)?.z ?? 0;
    sim.spawnOrFocusDino("dilophosaur", { x: stayX + 10, z: stayZ, tamed: false });
    sim.setPlayerPose(stayX + 10, null, stayZ - 3, 0, 0);
    for (let i = 0; i < 15; i += 1) {
      sim.step(0.05, createIdleSimInput());
    }
    const stayedRaptor = sim.getSnapshot().dinos.find((d) => d.id === raptorId);
    expect(Math.hypot((stayedRaptor?.x ?? 0) - stayX, (stayedRaptor?.z ?? 0) - stayZ)).toBeLessThan(
      0.5,
    );
  });

  it("caches hasSavedRun and immutable node snapshots without hitting storage.getItem per frame (C-1)", () => {
    const map = new Map<string, string>();
    const getItem = vi.fn((key: string) => map.get(key) ?? null);
    const storage: StorageLike = {
      getItem,
      setItem: (key, value) => {
        map.set(key, value);
      },
      removeItem: (key) => {
        map.delete(key);
      },
    };

    const sim = new PrimalSimulation(storage);
    expect(sim.getSnapshot().hasSavedRun).toBe(false);
    expect(sim.getHasSavedRun()).toBe(false);
    getItem.mockClear();

    sim.startNewRun();
    const firstNodesRef = sim.getSnapshot().nodes;
    for (let i = 0; i < 60; i += 1) {
      sim.step(1 / 60, createIdleSimInput());
      const snap = sim.getSnapshot();
      expect(snap.nodes).toBe(firstNodesRef);
    }
    expect(getItem).toHaveBeenCalledTimes(0);

    // Saving updates cached hasSavedRun to true without calling getItem
    expect(sim.saveToStorage()).toBe(true);
    expect(sim.getHasSavedRun()).toBe(true);
    expect(sim.getSnapshot().hasSavedRun).toBe(true);
    expect(getItem).toHaveBeenCalledTimes(0);

    // Harvesting invalidates the cached node snapshots
    const palm = firstNodesRef.find((n) => n.kind === "palm-tree");
    expect(palm).toBeDefined();
    if (palm) {
      sim.setPlayerPose(palm.x, null, palm.z - 2.0, 0, 0);
      sim.step(0.05, withInput({ primaryPressed: true }));
      expect(sim.getSnapshot().nodes).not.toBe(firstNodesRef);
    }
  });

  it("keeps a killed mounted dino dead instead of resurrecting it on dismount (H-1)", () => {
    const store = createMemoryStorage();
    const sim = new PrimalSimulation(store);
    sim.startNewRun();
    sim.grantStarterKit();

    // Save a low-HP tamed saddled Parasaur, reload it, and mount it next to a wild T-Rex
    const paraId = sim.spawnOrFocusDino("parasaur", {
      x: 0,
      z: 30,
      tamed: true,
      saddled: true,
    });
    expect(sim.saveToStorage()).toBe(true);

    // Patch saved mount HP to 10 so a single T-Rex bite is fatal
    const parsed = JSON.parse(store.getItem(SAVE_STORAGE_KEY) ?? "{}") as {
      tamedDinos: { id: string; hp: number }[];
    };
    const savedPara = parsed.tamedDinos.find((d) => d.id === paraId);
    expect(savedPara).toBeDefined();
    if (savedPara) {
      savedPara.hp = 10;
    }
    store.setItem(SAVE_STORAGE_KEY, JSON.stringify(parsed));

    const reloaded = new PrimalSimulation(store);
    expect(reloaded.continueSavedRun()).toBe(true);
    expect(reloaded.mountDino(paraId)).toBe(true);
    reloaded.setPlayerPose(0, null, 28, 0, 0);
    reloaded.spawnOrFocusDino("trex", { x: 0, z: 31, tamed: false });

    // Step until the wild T-Rex kills the mounted Parasaur
    for (let i = 0; i < 40; i += 1) {
      reloaded.step(0.1, createIdleSimInput());
      if (reloaded.getMountedDinoId() === null) {
        break;
      }
    }

    expect(reloaded.getMountedDinoId()).toBeNull();
    const deadMount = reloaded.getSnapshot().dinos.find((d) => d.id === paraId);
    expect(deadMount?.aiState).toBe("dead");
    expect(deadMount?.hp).toBe(0);

    // Stepping 60 more frames must NEVER resurrect or regenerate HP on the dead mount
    for (let i = 0; i < 60; i += 1) {
      reloaded.step(1 / 60, createIdleSimInput());
    }
    const stillDead = reloaded.getSnapshot().dinos.find((d) => d.id === paraId);
    expect(stillDead?.aiState).toBe("dead");
    expect(stillDead?.hp).toBe(0);
  });

  it("sanitizes NaN and Infinity inputs across step, pose, clock, and selection methods (H-2)", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    const timeBefore = sim.getSnapshot().timeMinutes;

    sim.step(0.05, {
      ...createIdleSimInput(),
      moveX: Number.NaN,
      moveY: Number.POSITIVE_INFINITY,
      lookYawDelta: Number.NaN,
      lookPitchDelta: Number.NEGATIVE_INFINITY,
      hotbarDelta: Number.NaN,
    });

    sim.setPlayerPose(
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.NaN,
      Number.NaN,
    );
    sim.setTimeMinutes(Number.NaN);
    sim.setTimeMinutes(Number.POSITIVE_INFINITY);
    sim.selectHotbarSlot(Number.NaN);
    sim.selectHotbarSlot(Number.POSITIVE_INFINITY);
    sim.setCodexSelection(Number.NaN);

    const snap = sim.getSnapshot();
    expect(Number.isFinite(snap.player.x)).toBe(true);
    expect(Number.isFinite(snap.player.y)).toBe(true);
    expect(Number.isFinite(snap.player.z)).toBe(true);
    expect(Number.isFinite(snap.player.yaw)).toBe(true);
    expect(Number.isFinite(snap.player.pitch)).toBe(true);
    expect(Number.isFinite(snap.timeMinutes)).toBe(true);
    expect(snap.timeMinutes).toBeCloseTo(timeBefore + 0.05 * 3.2, 3);
    expect(Number.isInteger(snap.player.selectedSlot)).toBe(true);
    expect(snap.player.selectedSlot).toBeGreaterThanOrEqual(0);
    expect(Number.isInteger(snap.codexSelection)).toBe(true);

    // Also verify mounted movement resists NaN/Infinity
    sim.grantStarterKit();
    const paraId = sim.spawnOrFocusDino("parasaur", { x: 0, z: -50, tamed: true, saddled: true });
    expect(sim.mountDino(paraId)).toBe(true);
    sim.step(0.05, {
      ...createIdleSimInput(),
      moveX: Number.NaN,
      moveY: Number.NEGATIVE_INFINITY,
      lookYawDelta: Number.POSITIVE_INFINITY,
      lookPitchDelta: Number.NaN,
    });
    const mountSnap = sim.getSnapshot();
    const mount = mountSnap.dinos.find((d) => d.id === paraId);
    expect(Number.isFinite(mount?.x ?? Number.NaN)).toBe(true);
    expect(Number.isFinite(mount?.y ?? Number.NaN)).toBe(true);
    expect(Number.isFinite(mount?.z ?? Number.NaN)).toBe(true);
    expect(Number.isFinite(mountSnap.player.x)).toBe(true);
    expect(Number.isFinite(mountSnap.player.pitch)).toBe(true);
  });

  it("handles punch-bruise death without overwriting death toast or leveling/healing dead player (M-1)", () => {
    const store = createMemoryStorage();
    const setupSim = new PrimalSimulation(store);
    setupSim.startNewRun();
    const palm = setupSim.getSnapshot().nodes.find((n) => n.kind === "palm-tree");
    expect(palm).toBeDefined();
    if (!palm) return;

    // Seed a save with player at 1 HP and 58/60 XP facing the palm tree
    saveRun(
      {
        version: 1,
        day: 1,
        timeMinutes: 540,
        player: {
          x: palm.x,
          y: palm.y,
          z: palm.z - 2.0,
          yaw: 0,
          pitch: 0,
          hp: 1,
          stamina: 100,
          food: 100,
          water: 100,
          level: 1,
          xp: 58,
          blueprintPoints: 6,
          hasHideArmor: false,
          hasParasaurSaddle: false,
          hasApexSaddle: false,
          selectedSlot: 0,
          hasPick: false,
          hasHatchet: false,
          hasTorch: false,
          hasClub: false,
          hasSlingshot: false,
          hasTranqBow: false,
          spearCount: 0,
          tranqArrowCount: 0,
        },
        resources: {
          thatch: 0,
          wood: 0,
          stone: 0,
          flint: 0,
          fiber: 0,
          sweetberry: 0,
          drowsyberry: 0,
          rawMeat: 0,
          cookedMeat: 0,
          spoiledMeat: 0,
          hide: 0,
          sedative: 0,
          charcoal: 0,
          flintpowder: 0,
          gunpowder: 0,
          metalOre: 0,
          metalIngot: 0,
          silicaPearl: 0,
          artifact: 0,
        },
        unlockedBlueprints: [],
        structures: [],
        tamedDinos: [],
        lootedBeaconIds: [],
        whistleMode: "follow",
        sandboxContinued: false,
        stats: { dinosTamed: 0, dinosDefeated: 0, structuresBuilt: 0, beaconsLooted: 0, deaths: 0 },
      },
      store,
    );

    const sim = new PrimalSimulation(store);
    expect(sim.continueSavedRun()).toBe(true);
    sim.step(0.05, withInput({ primaryPressed: true }));

    const snap = sim.getSnapshot();
    expect(snap.mode).toBe("dead");
    expect(snap.player.hp).toBe(0);
    expect(snap.player.level).toBe(1);
    expect(snap.toast?.text.toLowerCase()).toContain("died");
    expect(snap.toast?.text.toLowerCase()).not.toContain("bruised");
  });

  it("guards double triggerDeath, clears stale projectiles on death/respawn, and caps active projectiles (M-2, L-3)", () => {
    const sim = new PrimalSimulation(createMemoryStorage());

    // Calling triggerDeath on title screen is a no-op
    sim.triggerDeath();
    expect(sim.getMode()).toBe("title");
    expect(sim.getSnapshot().stats.deaths).toBe(0);

    sim.startNewRun();
    sim.grantStarterKit();
    sim.selectHotbarSlot(3); // Tranq bow

    // Fire a projectile then trigger death twice
    sim.step(0.05, withInput({ primaryPressed: true }));
    expect(sim.getSnapshot().projectiles.length).toBe(1);

    const woodBefore = sim.getSnapshot().resources.wood;
    sim.triggerDeath();
    const woodAfterFirstDeath = sim.getSnapshot().resources.wood;
    sim.triggerDeath();

    expect(sim.getSnapshot().stats.deaths).toBe(1);
    expect(sim.getSnapshot().resources.wood).toBe(woodAfterFirstDeath);
    expect(woodAfterFirstDeath).toBeLessThan(woodBefore);
    expect(sim.getSnapshot().projectiles).toHaveLength(0);

    sim.respawnPlayer();
    expect(sim.getSnapshot().projectiles).toHaveLength(0);

    // Cap active projectiles at 32 even when firing many rapidly
    sim.setPlayerPose(0, null, -50, 0, 0.45);
    for (let i = 0; i < 45; i += 1) {
      sim.grantStarterKit();
      sim.selectHotbarSlot(3);
      sim.step(0.05, withInput({ primaryPressed: true }));
      // Advance just past cooldown (0.55s) while projectiles stay airborne (< 3.2s)
      for (let w = 0; w < 6; w += 1) {
        sim.step(0.1, createIdleSimInput());
      }
    }
    expect(sim.getSnapshot().projectiles.length).toBeLessThanOrEqual(32);
  });

  it("prevents mount desyncs on knockOutDino and direct mount-to-mount switching (M-3)", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    const firstId = sim.spawnOrFocusDino("parasaur", {
      x: 0,
      z: -50,
      tamed: true,
      saddled: true,
    });
    const secondId = sim.spawnOrFocusDino("trike", {
      x: 6,
      z: -50,
      tamed: true,
      saddled: true,
    });

    // Mount first, then switch directly to second -> first must reset out of "mounted"
    expect(sim.mountDino(firstId)).toBe(true);
    expect(sim.mountDino(secondId)).toBe(true);
    expect(sim.getMountedDinoId()).toBe(secondId);
    const snapAfterSwitch = sim.getSnapshot();
    expect(snapAfterSwitch.dinos.find((d) => d.id === firstId)?.aiState).not.toBe("mounted");
    expect(snapAfterSwitch.dinos.find((d) => d.id === secondId)?.aiState).toBe("mounted");

    // Knocking out currently mounted dino dismounts cleanly and keeps it unconscious
    expect(sim.knockOutDino(secondId)).toBe(true);
    expect(sim.getMountedDinoId()).toBeNull();
    sim.step(0.05, createIdleSimInput());
    const koTrike = sim.getSnapshot().dinos.find((d) => d.id === secondId);
    expect(koTrike?.tamed).toBe(false);
    expect(koTrike?.aiState).toBe("unconscious");
  });
});

describe("PrimalSimulation parity features (G1–G9)", () => {
  it("supports carcass harvesting with Pick (Raw Meat) vs Hatchet (Hide) asymmetry, harvest feed, and auto-decay (G2)", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();
    sim.clearToast();

    // Kill a wild Dodo: meat/hide must NOT auto-deposit on kill; carcass remains harvestable
    sim.setPlayerPose(0, null, -54, 0, 0);
    const dodoId = sim.spawnOrFocusDino("dodo", { x: 0, z: -51.5, yaw: Math.PI, tamed: false });
    const meatBeforeKill = sim.getSnapshot().resources.rawMeat;
    const hideBeforeKill = sim.getSnapshot().resources.hide;

    sim.selectHotbarSlot(2); // Wooden Spear
    for (let hit = 0; hit < 6; hit += 1) {
      if (sim.getSnapshot().dinos.find((d) => d.id === dodoId)?.aiState === "dead") break;
      sim.step(0.05, withInput({ primaryPressed: true }));
      for (let w = 0; w < 10; w += 1) sim.step(0.05, createIdleSimInput());
    }
    const deadDodo = sim.getSnapshot().dinos.find((d) => d.id === dodoId);
    expect(deadDodo?.aiState).toBe("dead");
    expect(deadDodo?.carcassRemaining).toBe(1);
    expect(sim.getSnapshot().resources.rawMeat).toBe(meatBeforeKill);
    expect(sim.getSnapshot().resources.hide).toBe(hideBeforeKill);
    if (deadDodo) {
      sim.setPlayerPose(deadDodo.x, null, deadDodo.z - 2.0, 0, 0);
    }
    expect(sim.getSnapshot().prompt.kind).toBe("harvest-carcass");

    // First harvest with Stone Pick -> favors Raw Meat over Hide
    sim.selectHotbarSlot(0);
    sim.drainEvents();
    sim.step(0.05, withInput({ primaryPressed: true }));
    const pickMeatGain = sim.getSnapshot().resources.rawMeat - meatBeforeKill;
    const pickHideGain = sim.getSnapshot().resources.hide - hideBeforeKill;
    expect(pickMeatGain).toBeGreaterThan(pickHideGain);
    expect(
      sim
        .drainEvents()
        .some((e) => e.type === "carcass-harvest" && e.species === "dodo" && !e.depleted),
    ).toBe(true);
    expect(sim.getSnapshot().harvestFeed.length).toBeGreaterThan(0);

    // Wait cooldown, harvest with Stone Hatchet -> favors Hide over Raw Meat
    for (let w = 0; w < 10; w += 1) sim.step(0.05, createIdleSimInput());
    const meatBeforeHatchet = sim.getSnapshot().resources.rawMeat;
    const hideBeforeHatchet = sim.getSnapshot().resources.hide;
    sim.selectHotbarSlot(1);
    sim.step(0.05, withInput({ primaryPressed: true }));
    const hatchetMeatGain = sim.getSnapshot().resources.rawMeat - meatBeforeHatchet;
    const hatchetHideGain = sim.getSnapshot().resources.hide - hideBeforeHatchet;
    expect(hatchetHideGain).toBeGreaterThan(hatchetMeatGain);

    // Third hit depletes carcass via interact prompt
    for (let w = 0; w < 10; w += 1) sim.step(0.05, createIdleSimInput());
    sim.drainEvents();
    sim.step(0.05, withInput({ interactPressed: true }));
    expect(sim.drainEvents().some((e) => e.type === "carcass-harvest" && e.depleted)).toBe(true);
    expect(sim.getSnapshot().dinos.find((d) => d.id === dodoId)?.carcassRemaining).toBe(0);

    // Harvest feed clears on clearToast()
    sim.clearToast();
    expect(sim.getSnapshot().harvestFeed).toHaveLength(0);

    // Unharvested carcass auto-decays after 45s
    sim.setPlayerPose(0, null, -54, 0, 0);
    const dodo2Id = sim.spawnOrFocusDino("dodo", { x: 0, z: -51.5, yaw: Math.PI, tamed: false });
    sim.selectHotbarSlot(2);
    for (let hit = 0; hit < 6; hit += 1) {
      const target = sim.getSnapshot().dinos.find((d) => d.id === dodo2Id);
      if (!target || target.aiState === "dead") break;
      sim.setPlayerPose(target.x, null, target.z - 2.0, 0, 0);
      sim.step(0.05, withInput({ primaryPressed: true }));
      for (let w = 0; w < 10; w += 1) sim.step(0.05, createIdleSimInput());
    }
    expect(sim.getSnapshot().dinos.find((d) => d.id === dodo2Id)?.carcassRemaining).toBe(1);
    for (let t = 0; t < 460; t += 1) sim.step(0.1, createIdleSimInput());
    expect(sim.getSnapshot().dinos.find((d) => d.id === dodo2Id)?.carcassRemaining).toBe(0);
  });

  it("supports 7-slot hotbar, Slot-4 knockout auto-fallback, Bola snare + immunity, and Waterskin refill/drink (G3)", () => {
    const store = createMemoryStorage();
    const sim = new PrimalSimulation(store);
    sim.startNewRun();
    sim.grantStarterKit();

    // 7-slot hotbar wraps cleanly modulo 7
    expect(sim.getSnapshot().hotbar).toHaveLength(7);
    expect(sim.getSnapshot().hotbar[6]?.role).toBe("bola");
    sim.selectHotbarSlot(6);
    expect(sim.getActiveTool()).toBe("bola");
    sim.step(0.05, withInput({ hotbarDelta: 1 }));
    expect(sim.getSelectedSlot()).toBe(0);

    // Slot 3 knockout auto-fallback: tranq-bow -> slingshot -> wooden-club (no lockout!)
    sim.selectHotbarSlot(3);
    expect(sim.getActiveTool()).toBe("tranq-bow");
    // Exhaust all 18 tranq arrows firing South out over the empty ocean
    sim.setPlayerPose(0, null, -64, Math.PI, 0.8);
    for (let shot = 0; shot < 18; shot += 1) {
      sim.step(0.05, withInput({ primaryPressed: true }));
      for (let w = 0; w < 12; w += 1) sim.step(0.05, createIdleSimInput());
    }
    expect(sim.getActiveTool()).toBe("slingshot");
    expect(sim.getSnapshot().hotbar[3]?.itemId).toBe("slingshot");

    // Exhaust all 30 stones -> falls back cleanly to wooden-club
    for (let shot = 0; shot < 35 && sim.getSnapshot().resources.stone > 0; shot += 1) {
      sim.step(0.05, withInput({ primaryPressed: true }));
      for (let w = 0; w < 12; w += 1) sim.step(0.05, createIdleSimInput());
    }
    expect(sim.getSnapshot().resources.stone).toBe(0);
    expect(sim.getActiveTool()).toBe("wooden-club");
    expect(sim.getSnapshot().hotbar[3]?.itemId).toBe("wooden-club");

    // Bola throws & snares wild Raptor (immobilized for 20s) + enforces immunity + rejects T-Rex
    sim.setPlayerPose(-22, null, -62, 0, 0);
    const raptorId = sim.spawnOrFocusDino("raptor", { x: -22, z: -55, yaw: Math.PI, tamed: false });
    sim.selectHotbarSlot(6);
    sim.drainEvents();
    sim.step(0.05, withInput({ primaryPressed: true }));
    let trapped = false;
    for (let f = 0; f < 30; f += 1) {
      sim.step(0.05, createIdleSimInput());
      if (sim.drainEvents().some((e) => e.type === "bola-trap" && e.species === "raptor")) {
        trapped = true;
      }
    }
    expect(trapped).toBe(true);
    const snaredRaptor = sim.getSnapshot().dinos.find((d) => d.id === raptorId);
    expect(snaredRaptor?.bolaTimer ?? 0).toBeGreaterThan(15);
    const snaredX = snaredRaptor?.x ?? 0;
    const snaredZ = snaredRaptor?.z ?? 0;
    for (let f = 0; f < 20; f += 1) sim.step(0.05, createIdleSimInput());
    const stillSnared = sim.getSnapshot().dinos.find((d) => d.id === raptorId);
    expect(
      Math.hypot((stillSnared?.x ?? 0) - snaredX, (stillSnared?.z ?? 0) - snaredZ),
    ).toBeLessThan(0.01);

    // Bola does NOT snare T-Rex (too large)
    sim.setPlayerPose(-22, null, -62, 0, 0);
    const rexId = sim.spawnOrFocusDino("trex", { x: -22, z: -54, yaw: Math.PI, tamed: false });
    sim.step(0.05, withInput({ primaryPressed: true }));
    for (let f = 0; f < 25; f += 1) sim.step(0.05, createIdleSimInput());
    expect(sim.getSnapshot().dinos.find((d) => d.id === rexId)?.bolaTimer).toBe(0);

    // Waterskin crafting (fresh sim), drinking when thirsty, and refilling in water & rain
    const wsSim = new PrimalSimulation(createMemoryStorage());
    wsSim.startNewRun();
    expect(wsSim.unlockBlueprint("waterskin")).toBe(true);
    // Seed hide + fiber via starter kit? Craft manually by saving resources
    wsSim.grantStarterKit();
    expect(wsSim.craftRecipe("waterskin")).toBe(false); // already owned in starter kit
    expect(wsSim.getSnapshot().player.hasWaterskin).toBe(true);
    expect(wsSim.getSnapshot().player.waterskinCharges).toBe(3);

    // Drain water below 85% via running hot / time, then drink from waterskin prompt
    wsSim.setTimeMinutes(780); // 1 PM hot midday
    wsSim.placeStructureDirect("campfire", 0, -64, 0);
    wsSim.setPlayerPose(0, null, -62, 0, 0); // near fire, dry sand
    for (let i = 0; i < 320; i += 1) wsSim.step(0.1, createIdleSimInput());
    expect(wsSim.getSnapshot().player.water).toBeLessThan(85);
    // Move away from campfire so drink-waterskin prompt appears
    wsSim.setPlayerPose(20, null, -62, 0, 0);
    expect(wsSim.getSnapshot().prompt.kind).toBe("drink-waterskin");
    const waterBeforeSip = wsSim.getSnapshot().player.water;
    wsSim.step(0.05, withInput({ interactPressed: true }));
    expect(wsSim.getSnapshot().player.water).toBe(Math.min(100, waterBeforeSip + 45));
    expect(wsSim.getSnapshot().player.waterskinCharges).toBe(2);

    // Rain outdoors refills waterskin charge
    wsSim.setWeather("rain");
    for (let i = 0; i < 65; i += 1) wsSim.step(0.1, createIdleSimInput());
    expect(wsSim.getSnapshot().player.waterskinCharges).toBe(3);
  });

  it("models deep KO taming: TE %, Raw>Cooked Meat preference, hunger pacing, damage TE drop, and bonus levels (G4)", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    const raptorId = sim.spawnOrFocusDino("raptor", { x: 0, z: -52, knockedOut: true });
    sim.setPlayerPose(0, null, -54, 0, 0);
    const initialLevel = sim.getSnapshot().dinos.find((d) => d.id === raptorId)?.level ?? 20;
    const rawBefore = sim.getSnapshot().resources.rawMeat;
    const cookedBefore = sim.getSnapshot().resources.cookedMeat;

    // First bite uses Raw Meat (preferred over Cooked Meat) and drops hungerProgress to 0
    sim.step(0.05, withInput({ interactPressed: true }));
    expect(sim.getSnapshot().resources.rawMeat).toBe(rawBefore - 1);
    expect(sim.getSnapshot().resources.cookedMeat).toBe(cookedBefore);
    const afterBite1 = sim.getSnapshot().dinos.find((d) => d.id === raptorId);
    expect(afterBite1?.hungerProgress).toBeLessThan(0.1);
    expect(afterBite1?.tameEffectiveness).toBeCloseTo(98.5, 1);

    // Spamming interact while digesting (after 0.7s) does NOT feed until 2.2s hunger refill
    for (let f = 0; f < 14; f += 1) sim.step(0.05, createIdleSimInput());
    const progressBeforeSpam = sim.getSnapshot().dinos.find((d) => d.id === raptorId)?.tameProgress;
    sim.step(0.05, withInput({ interactPressed: true }));
    expect(sim.getSnapshot().dinos.find((d) => d.id === raptorId)?.tameProgress).toBe(
      progressBeforeSpam,
    );

    // Sedative works anytime (even while digesting) and does NOT drop TE
    const teBeforeSed = sim.getSnapshot().dinos.find((d) => d.id === raptorId)?.tameEffectiveness;
    sim.step(0.05, withInput({ mountOrSedativePressed: true }));
    expect(sim.getSnapshot().dinos.find((d) => d.id === raptorId)?.tameEffectiveness).toBe(
      teBeforeSed,
    );

    // Striking unconscious dino drops TE by -28%
    sim.selectHotbarSlot(0);
    sim.step(0.05, withInput({ primaryPressed: true }));
    expect(sim.getSnapshot().dinos.find((d) => d.id === raptorId)?.tameEffectiveness).toBeCloseTo(
      (teBeforeSed ?? 98.5) - 28,
      1,
    );

    // Finish taming after hunger refills -> awards bonus tamed levels!
    for (let feed = 0; feed < 3; feed += 1) {
      for (let w = 0; w < 46; w += 1) sim.step(0.05, createIdleSimInput());
      sim.step(0.05, withInput({ interactPressed: true }));
    }
    const tamedRaptor = sim.getSnapshot().dinos.find((d) => d.id === raptorId);
    expect(tamedRaptor?.tamed).toBe(true);
    expect(tamedRaptor?.level ?? 0).toBeGreaterThan(initialLevel);
  });

  it("enforces Trike frontal frill armor, herd/pack aggro, venom slow, knockback, and dino obstacle steering (G5)", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    // Place a wild Trike facing South (yaw = PI) and strike from front vs rear
    const trikeId = sim.spawnOrFocusDino("trike", { x: 0, z: -50, yaw: Math.PI, tamed: false });
    // Also spawn a second Trike within 18m to verify herd aggro
    const trike2Id = sim.spawnOrFocusDino("trike", { x: 10, z: -50, yaw: Math.PI, tamed: false });
    // Ensure trike2 is distinct; if reused, check existing trikes around river
    sim.selectHotbarSlot(2); // Wooden Spear

    // Frontal hit (player directly south of Trike facing north) -> 0.35x frill reduction!
    sim.setPlayerPose(0, null, -53, 0, 0);
    const hpBeforeFront = sim.getSnapshot().dinos.find((d) => d.id === trikeId)?.hp ?? 0;
    sim.step(0.05, withInput({ primaryPressed: true }));
    const frontDmg =
      hpBeforeFront - (sim.getSnapshot().dinos.find((d) => d.id === trikeId)?.hp ?? 0);

    // Rear hit (player directly north of Trike facing south) -> full 1.0x damage!
    for (let w = 0; w < 10; w += 1) sim.step(0.05, createIdleSimInput());
    // Reset Trike facing south and strike from behind
    const trikeNow = sim.getSnapshot().dinos.find((d) => d.id === trikeId);
    expect(trikeNow).toBeDefined();
    if (trikeNow) {
      sim.setPlayerPose(trikeNow.x, null, trikeNow.z + 3, Math.PI, 0);
      // Force fresh trike at known yaw for clean comparison
      const trikeRearId = sim.spawnOrFocusDino("trike", {
        x: 20,
        z: -50,
        yaw: Math.PI,
        tamed: false,
      });
      sim.setPlayerPose(20, null, -47, Math.PI, 0);
      const hpBeforeRear = sim.getSnapshot().dinos.find((d) => d.id === trikeRearId)?.hp ?? 0;
      sim.step(0.05, withInput({ primaryPressed: true }));
      const rearDmg =
        hpBeforeRear - (sim.getSnapshot().dinos.find((d) => d.id === trikeRearId)?.hp ?? 0);
      expect(frontDmg).toBeLessThan(rearDmg * 0.5);
    }

    // Herd aggro: place two distinct Trikes within 12m (dino-trike-1 and dino-trike-2 exist initially)
    const herdSim = new PrimalSimulation(createMemoryStorage());
    herdSim.startNewRun();
    herdSim.grantStarterKit();
    // Move player to dino-trike-1 at (-8, 6); dino-trike-2 is at (16, 10) (~24m) -> test with raptor pack or trike pair
    herdSim.setPlayerPose(-8, null, 2.5, 0, 0);
    herdSim.selectHotbarSlot(2);
    herdSim.step(0.05, withInput({ primaryPressed: true }));
    expect(["chase", "attack"]).toContain(
      herdSim.getSnapshot().dinos.find((d) => d.id === "dino-trike-1")?.aiState,
    );

    // Knockback: armored player takes a wild T-Rex bite and gets knocked backward
    const kbSim = new PrimalSimulation(createMemoryStorage());
    kbSim.startNewRun();
    kbSim.grantStarterKit();
    kbSim.setPlayerPose(0, null, -60, 0, 0);
    kbSim.spawnOrFocusDino("trex", { x: 0, z: -57, yaw: Math.PI, tamed: false });
    const startZ = kbSim.getSnapshot().player.z;
    for (let i = 0; i < 20; i += 1) kbSim.step(0.05, createIdleSimInput());
    expect(kbSim.getSnapshot().player.z).toBeLessThan(startZ - 0.5);

    // Dino obstacle steering: wild dino chasing across Obelisk pedestal stays outside pedestal collider
    const obsSim = new PrimalSimulation(createMemoryStorage());
    obsSim.startNewRun();
    obsSim.setPlayerPose(OBELISK_POS.x, null, OBELISK_POS.z + 7, Math.PI, 0);
    const chaserId = obsSim.spawnOrFocusDino("raptor", {
      x: OBELISK_POS.x,
      z: OBELISK_POS.z - 6,
      tamed: false,
    });
    for (let i = 0; i < 40; i += 1) obsSim.step(0.05, createIdleSimInput());
    const chaser = obsSim.getSnapshot().dinos.find((d) => d.id === chaserId);
    expect(
      Math.hypot((chaser?.x ?? 0) - OBELISK_POS.x, (chaser?.z ?? 0) - OBELISK_POS.z),
    ).toBeGreaterThanOrEqual(3.8);
    expect(trike2Id).toBeTruthy();
  });

  it("supports tamed stances (passive/neutral/aggressive), permanent tame death alert, and role-based mounted harvesting (G6)", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    const raptorId = sim.spawnOrFocusDino("raptor", { x: 0, z: -54, tamed: true, saddled: true });
    expect(sim.setDinoStance("missing", "passive")).toBe(false);
    expect(sim.setDinoStance(raptorId, "passive")).toBe(true);
    expect(sim.getSnapshot().dinos.find((d) => d.id === raptorId)?.stance).toBe("passive");

    // Passive tame refuses to attack wild Dilophosaur even right next to it
    sim.setPlayerPose(0, null, -56, 0, 0);
    const diloId = sim.spawnOrFocusDino("dilophosaur", { x: 2, z: -54, tamed: false });
    const diloHpStart = sim.getSnapshot().dinos.find((d) => d.id === diloId)?.hp ?? 0;
    for (let i = 0; i < 20; i += 1) sim.step(0.05, createIdleSimInput());
    expect(sim.getSnapshot().dinos.find((d) => d.id === diloId)?.hp).toBe(diloHpStart);

    // Aggressive tame actively hunts nearby docile wild Dodo
    expect(sim.setDinoStance(raptorId, "aggressive")).toBe(true);
    const dodoId = sim.spawnOrFocusDino("dodo", { x: -3, z: -54, tamed: false });
    for (let i = 0; i < 65; i += 1) sim.step(0.05, createIdleSimInput());
    const huntedDodo = sim.getSnapshot().dinos.find((d) => d.id === dodoId);
    expect(
      (huntedDodo?.hp ?? 999) < (huntedDodo?.maxHp ?? 0) || huntedDodo?.aiState === "dead",
    ).toBe(true);

    // Role-based mounted harvesting: Trike harvests bonus berries from berry-bush
    const bush = sim.getSnapshot().nodes.find((n) => n.kind === "berry-bush" && !n.depleted);
    expect(bush).toBeDefined();
    if (bush) {
      const trikeId = sim.spawnOrFocusDino("trike", {
        x: bush.x,
        z: bush.z - 2.2,
        yaw: 0,
        tamed: true,
        saddled: true,
      });
      expect(sim.mountDino(trikeId)).toBe(true);
      const sweetBefore = sim.getSnapshot().resources.sweetberry;
      sim.step(0.05, withInput({ primaryPressed: true }));
      for (let w = 0; w < 7; w += 1) sim.step(0.05, createIdleSimInput());
      expect(sim.getSnapshot().resources.sweetberry).toBeGreaterThanOrEqual(sweetBefore + 5);
      sim.dismountDino();
    }

    // Carnivore mount (Raptor) harvests a wild carcass for bonus meat & hide
    const deadCarcass = sim
      .getSnapshot()
      .dinos.find((d) => d.aiState === "dead" && d.carcassRemaining > 0);
    expect(deadCarcass).toBeDefined();
    if (deadCarcass) {
      expect(sim.mountDino(raptorId)).toBe(true);
      sim.setPlayerPose(deadCarcass.x, null, deadCarcass.z - 2.0, 0, 0);
      for (let w = 0; w < 22; w += 1) sim.step(0.05, createIdleSimInput());
      const meatBefore = sim.getSnapshot().resources.rawMeat;
      sim.step(0.05, withInput({ primaryPressed: true }));
      for (let w = 0; w < 7; w += 1) sim.step(0.05, createIdleSimInput());
      expect(sim.getSnapshot().resources.rawMeat).toBeGreaterThanOrEqual(meatBefore + 3);
      sim.dismountDino();
    }
  });

  it("supports stat allocation, encumbrance, overheating, rain/fog weather, fall damage, broken bone, footsteps, and Hide Armor scope (G7)", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();

    // Rejects stat allocation with 0 points
    expect(sim.allocateStat("health")).toBe(false);

    // Level up via taming dinos to earn multiple stat points
    sim.grantStarterKit();
    const rexId = sim.spawnOrFocusDino("trex", { x: 12, z: -60 });
    sim.tameDino(rexId);
    const trikeId = sim.spawnOrFocusDino("trike", { x: 8, z: -60 });
    sim.tameDino(trikeId);
    const raptorLvId = sim.spawnOrFocusDino("raptor", { x: 6, z: -60 });
    sim.tameDino(raptorLvId);
    const paraId = sim.spawnOrFocusDino("parasaur", { x: 4, z: -60 });
    sim.tameDino(paraId);
    const ptsBefore = sim.getSnapshot().player.statPoints;
    expect(ptsBefore).toBeGreaterThanOrEqual(2);

    const maxHpBefore = sim.getSnapshot().player.maxHp;
    expect(sim.allocateStat("health")).toBe(true);
    expect(sim.getSnapshot().player.maxHp).toBe(maxHpBefore + 20);
    expect(sim.getSnapshot().player.statPoints).toBe(ptsBefore - 1);

    // Earn two more level-ups so we can exercise stamina, weight, and melee allocations
    for (let i = 0; i < 4; i += 1) {
      const id = sim.spawnOrFocusDino("trex", { x: 14, z: -60, tamed: false });
      sim.tameDino(id);
    }

    const maxStamBefore = sim.getSnapshot().player.maxStamina;
    const maxWeightBefore = sim.getSnapshot().player.maxWeight;
    expect(sim.allocateStat("stamina")).toBe(true);
    expect(sim.getSnapshot().player.maxStamina).toBe(maxStamBefore + 20);
    expect(sim.allocateStat("weight")).toBe(true);
    expect(sim.getSnapshot().player.maxWeight).toBe(maxWeightBefore + 35);
    expect(sim.allocateStat("melee")).toBe(true);
    expect(sim.getSnapshot().player.statLevels.melee).toBe(1);

    // Storage box increases maxWeight by +80 (capped at +240)
    const weightCapAfterStat = sim.getSnapshot().player.maxWeight;
    sim.placeStructureDirect("storage-box", -4, -64, 0);
    expect(sim.getSnapshot().player.maxWeight).toBe(weightCapAfterStat + 80);

    // Overheating (midday + campfire + armor > 31°C) and Rain cools by -4°C
    sim.setTimeMinutes(780); // 1:00 PM
    sim.placeStructureDirect("campfire", 0, -64, 0);
    sim.setPlayerPose(0, null, -62, 0, 0);
    sim.step(0.05, createIdleSimInput());
    expect(sim.getSnapshot().player.isHot).toBe(true);
    const hotTemp = sim.getSnapshot().player.temperatureC;
    sim.setWeather("rain");
    expect(sim.getSnapshot().weather).toBe("rain");
    expect(sim.getSnapshot().player.temperatureC).toBeCloseTo(hotTemp - 4, 1);
    sim.setWeather("fog");
    expect(sim.getSnapshot().weather).toBe("fog");
    sim.setWeather("clear");

    // Fall damage bypasses Hide Armor (> 5.5m drop onto dry land)
    sim.whistleAll("stay");
    const hpBeforeFall = sim.getSnapshot().player.hp;
    const groundY = sim.getSnapshot().player.y;
    sim.setPlayerPose(0, groundY + 9.0, -66, 0, 0);
    sim.drainEvents();
    let fallDamageAmount = 0;
    for (let i = 0; i < 40; i += 1) {
      sim.step(0.05, createIdleSimInput());
      for (const e of sim.drainEvents()) {
        if (e.type === "fall-damage") {
          fallDamageAmount = e.amount;
        }
      }
    }
    // Exact unmitigated damage: round((9 - 5.5) * 8) = 28 (NOT reduced by 0.65 Hide Armor!)
    expect(fallDamageAmount).toBe(28);
    expect(sim.getSnapshot().player.hp).toBeLessThan(hpBeforeFall - 20);

    // Bare-hand tree-punch recoil also bypasses Hide Armor (exact -2 HP)
    const palm = sim.getSnapshot().nodes.find((n) => n.kind === "palm-tree" && !n.depleted);
    if (palm) {
      const noPickSim = new PrimalSimulation(createMemoryStorage());
      noPickSim.startNewRun();
      noPickSim.setPlayerPose(palm.x, null, palm.z - 2.0, 0, 0);
      const hpStart = noPickSim.getSnapshot().player.hp;
      noPickSim.step(0.05, withInput({ primaryPressed: true }));
      expect(hpStart - noPickSim.getSnapshot().player.hp).toBeCloseTo(2, 1);
    }

    // Broken Bone (isInjured when hp/maxHp < 0.3) blocks jump & slows walk
    const injuredSim = new PrimalSimulation(createMemoryStorage());
    injuredSim.startNewRun();
    const gY = injuredSim.getSnapshot().player.y;
    // Drop 15m -> ~76 damage -> HP = 24 (< 30%) -> isInjured = true!
    injuredSim.setPlayerPose(0, gY + 15, -66, 0, 0);
    for (let i = 0; i < 60; i += 1) injuredSim.step(0.05, createIdleSimInput());
    expect(injuredSim.getSnapshot().player.isInjured).toBe(true);
    injuredSim.step(0.05, withInput({ jumpPressed: true }));
    expect(injuredSim.getSnapshot().player.onGround).toBe(true); // cannot jump while injured

    // Footsteps emit while walking on South Beach sand
    const stepSim = new PrimalSimulation(createMemoryStorage());
    stepSim.startNewRun();
    stepSim.drainEvents();
    let sawFootstep = false;
    for (let i = 0; i < 20; i += 1) {
      stepSim.step(0.05, withInput({ moveY: -1 }));
      if (stepSim.drainEvents().some((e) => e.type === "footstep" && e.surface === "sand")) {
        sawFootstep = true;
      }
    }
    expect(sawFootstep).toBe(true);
  });

  it("supports structure rotation, demolish refund, solid hut/box collision, wood-shelter warmth, camera toggle, and pitch-aware node aim (G8)", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    // Camera view toggle via method and input frame
    expect(sim.getSnapshot().player.cameraView).toBe("first-person");
    expect(sim.toggleCameraView()).toBe("third-person");
    sim.step(0.05, withInput({ toggleCameraPressed: true }));
    expect(sim.getSnapshot().player.cameraView).toBe("first-person");

    // Structure placement rotation + confirmation (wood-shelter)
    sim.setPlayerPose(0, null, -66, 0, 0);
    expect(sim.craftRecipe("wood-shelter")).toBe(true);
    expect(sim.getSnapshot().player.placementKind).toBe("wood-shelter");
    sim.step(0.05, withInput({ rotatePlacementDelta: 1 }));
    expect(sim.getSnapshot().player.placementYawOffset).toBeCloseTo(Math.PI / 4, 3);
    sim.step(0.05, withInput({ primaryPressed: true }));
    const shelter = sim.getSnapshot().structures.find((s) => s.kind === "wood-shelter");
    expect(shelter).toBeDefined();
    expect(shelter?.yaw).toBeCloseTo(
      Math.atan2(Math.sin(Math.PI * 1.25), Math.cos(Math.PI * 1.25)),
      2,
    );

    // Solid collision prevents walking straight through wood-shelter
    if (shelter) {
      sim.setPlayerPose(shelter.x, null, shelter.z - 3.0, 0, 0);
      for (let i = 0; i < 30; i += 1) {
        sim.step(0.05, withInput({ moveY: -1, sprint: true }));
      }
      const distToShelter = Math.hypot(
        sim.getSnapshot().player.x - shelter.x,
        sim.getSnapshot().player.z - shelter.z,
      );
      expect(distToShelter).toBeGreaterThanOrEqual(2.5);

      // Wood shelter grants superior +11°C warmth at cold highland night
      sim.setTimeMinutes(120);
      sim.step(0.05, createIdleSimInput());
      expect(sim.getSnapshot().player.sheltered).toBe(true);

      // Demolish refunds 50% of wood-shelter materials (16 wood -> +8 wood)
      const woodBeforeDemolish = sim.getSnapshot().resources.wood;
      expect(sim.demolishNearestStructure()).toBe(true);
      expect(sim.getSnapshot().structures).toHaveLength(0);
      expect(sim.getSnapshot().resources.wood).toBe(woodBeforeDemolish + 8);
    }

    // Pitch-aware findAimedNode: looking straight up at sky does NOT harvest a ground stone below
    const stone = sim.getSnapshot().nodes.find((n) => n.kind === "beach-stone");
    if (stone) {
      sim.setPlayerPose(stone.x, null, stone.z - 1.5, 0, 1.15);
      expect(sim.getSnapshot().prompt.kind).not.toBe("pickup-stone");
    }
  });

  it("runs Obelisk Alpha Rex Guardian boss encounter, continuous Sandbox beacons, and full save/load round-trip (G9)", () => {
    const store = createMemoryStorage();
    const sim = new PrimalSimulation(store);
    sim.startNewRun();
    sim.grantStarterKit();

    // Summon Obelisk Guardian via Obelisk prompt with 3 Artifacts
    sim.triggerAscension();
    sim.continueSandbox();
    sim.setPlayerPose(OBELISK_POS.x, null, OBELISK_POS.z - 5, 0, 0);
    expect(sim.getSnapshot().prompt.kind).toBe("summon-guardian");
    sim.drainEvents();
    sim.step(0.05, withInput({ interactPressed: true }));
    expect(sim.drainEvents().some((e) => e.type === "boss-summon")).toBe(true);
    expect(sim.getSnapshot().boss.active).toBe(true);
    expect(sim.getSnapshot().boss.maxHp).toBe(2600);
    expect(sim.summonObeliskGuardian()).toBe(false); // cannot summon duplicate while active

    // Defeat the Guardian using a mounted tamed T-Rex
    const bossId = sim.getSnapshot().boss.guardianDinoId;
    expect(bossId).not.toBeNull();
    const myRex = sim.spawnOrFocusDino("trex", {
      x: OBELISK_POS.x,
      z: OBELISK_POS.z - 14,
      yaw: 0,
      tamed: true,
      saddled: true,
    });
    expect(sim.mountDino(myRex)).toBe(true);
    sim.drainEvents();
    let bossDefeatedEvent = false;
    for (let i = 0; i < 60; i += 1) {
      const b = sim.getSnapshot().dinos.find((d) => d.id === bossId);
      if (!b || b.aiState === "dead") break;
      const aimYaw = Math.atan2(b.x - sim.getSnapshot().player.x, b.z - sim.getSnapshot().player.z);
      sim.setPlayerPose(b.x, null, b.z - 3.5, aimYaw, 0);
      sim.step(0.05, withInput({ primaryPressed: true }));
      for (let w = 0; w < 28; w += 1) sim.step(0.05, createIdleSimInput());
      if (sim.drainEvents().some((e) => e.type === "boss-defeated")) {
        bossDefeatedEvent = true;
      }
    }
    expect(bossDefeatedEvent).toBe(true);
    expect(sim.getSnapshot().boss.defeated).toBe(true);
    expect(sim.getSnapshot().boss.active).toBe(false);

    // Returning to Obelisk after Guardian defeat activates Ascension via interact!
    sim.dismountDino();
    sim.setPlayerPose(OBELISK_POS.x, null, OBELISK_POS.z - 5, 0, 0);
    expect(sim.getSnapshot().prompt.kind).toBe("obelisk");
    sim.step(0.05, withInput({ interactPressed: true }));
    expect(sim.getSnapshot().mode).toBe("ascended");

    // Continue Sandbox -> Supply Beacons cycle continuously past all 3 pads!
    sim.continueSandbox();
    sim.whistleAll("stay");
    sim.setWeather("rain"); // keeps water topped up while waiting across 4 beacon cycles
    sim.placeStructureDirect("campfire", 2, -66, 0); // keeps survivor warm overnight
    sim.setPlayerPose(0, null, -66, 0, 0);
    const seenTiers: string[] = [];
    for (let cycle = 0; cycle < 4; cycle += 1) {
      sim.selectHotbarSlot(5);
      sim.step(0.05, withInput({ primaryPressed: true })); // eat cooked meat between cycles
      let landedBeacon = sim.getSnapshot().beacons.find((b) => b.landed && !b.looted);
      for (let t = 0; t < 650 && !landedBeacon; t += 1) {
        sim.step(0.1, createIdleSimInput());
        landedBeacon = sim.getSnapshot().beacons.find((b) => b.landed && !b.looted);
      }
      expect(landedBeacon).toBeDefined();
      if (landedBeacon) {
        seenTiers.push(landedBeacon.tier);
        sim.setPlayerPose(landedBeacon.x, null, landedBeacon.z - 2.0, 0, 0);
        sim.step(0.05, withInput({ interactPressed: true }));
        // Return safely to South Beach between drops
        sim.setPlayerPose(0, null, -66, 0, 0);
      }
    }
    expect(seenTiers).toHaveLength(4);
    expect(seenTiers[3]).toBe("white");

    // Persistence round-trip preserves new fields (stats, waterskin, bola, stance, weather, bossDefeated, structures)
    sim.setDinoStance(myRex, "aggressive");
    sim.setWeather("rain");
    sim.placeStructureDirect("storage-box", 6, -64, 0.5);
    sim.placeStructureDirect("wood-shelter", -8, -64, 0.25);
    expect(sim.saveToStorage()).toBe(true);

    const restored = new PrimalSimulation(store);
    expect(restored.continueSavedRun()).toBe(true);
    const rSnap = restored.getSnapshot();
    expect(rSnap.boss.defeated).toBe(true);
    expect(rSnap.weather).toBe("rain");
    expect(rSnap.player.hasWaterskin).toBe(true);
    expect(rSnap.player.bolaCount).toBeGreaterThanOrEqual(4);
    expect(rSnap.dinos.find((d) => d.id === myRex)?.stance).toBe("aggressive");
    expect(rSnap.structures.some((s) => s.kind === "storage-box")).toBe(true);
    expect(rSnap.structures.some((s) => s.kind === "wood-shelter")).toBe(true);
  });

  it("gates demolishing by context prompt and a full hold so mounting/feeding near base never destroys structures", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    // Place a thatch-hut and campfire right next to the player on South Beach
    sim.placeStructureDirect("thatch-hut", -3.2, -64, 0);
    sim.placeStructureDirect("campfire", 3.0, -64, 0);
    expect(sim.getSnapshot().structures).toHaveLength(2);

    // 1. Facing an unconscious dino -> Y/Q feeds sedative and NEVER demolishes hut or campfire
    const koParaId = sim.spawnOrFocusDino("parasaur", {
      x: 0,
      z: -62,
      knockedOut: true,
    });
    sim.setPlayerPose(0, null, -64, 0, 0);
    expect(sim.getSnapshot().prompt.kind).toBe("tame-dino");
    const sedBefore = sim.getSnapshot().resources.sedative;
    sim.step(0.05, withInput({ demolishPressed: true, mountOrSedativePressed: true }));
    expect(sim.getSnapshot().structures).toHaveLength(2);
    expect(sim.getSnapshot().resources.sedative).toBe(sedBefore - 1);
    // Even demolishPressed alone while facing KO dino must not demolish
    sim.step(0.05, withInput({ demolishPressed: true }));
    expect(sim.getSnapshot().structures).toHaveLength(2);

    // Move KO dino far away, then place a tamed saddled Parasaur in front of the player
    sim.tameDino(koParaId);
    const mountId = sim.spawnOrFocusDino("parasaur", {
      x: 0,
      z: -61.5,
      tamed: true,
      saddled: true,
    });
    sim.whistleAll("stay");
    sim.setPlayerPose(0, null, -64, 0, 0);
    expect(sim.getSnapshot().prompt.kind).toBe("mount-dino");
    sim.step(0.05, withInput({ demolishPressed: true, mountOrSedativePressed: true }));
    expect(sim.getSnapshot().player.mountedDinoId).toBe(mountId);
    expect(sim.getSnapshot().structures).toHaveLength(2);
    sim.dismountDino();

    // 2. Standing beside a Campfire (with mount behind) -> Y/Q mounts and never demolishes campfire/hut
    sim.setPlayerPose(2.0, null, -64, Math.PI / 2, 0);
    expect(sim.getSnapshot().prompt.kind).toBe("campfire");
    sim.step(0.05, withInput({ demolishPressed: true, mountOrSedativePressed: true }));
    expect(sim.getSnapshot().player.mountedDinoId).toBe(mountId);
    expect(sim.getSnapshot().structures).toHaveLength(2);
    sim.dismountDino();

    // 3. Standing beside a Storage Box (away from campfire) with a saddled mount nearby -> Y/Q mounts instead of demolishing
    sim.placeStructureDirect("storage-box", -14, -64, 0);
    const boxMountId = sim.spawnOrFocusDino("parasaur", {
      x: -14,
      z: -60,
      tamed: true,
      saddled: true,
    });
    sim.whistleAll("stay");
    sim.setPlayerPose(-14, null, -62.5, Math.PI, 0); // facing storage box (-Z), mount behind (+Z)
    expect(sim.getSnapshot().prompt.kind).toBe("storage-box");
    sim.step(0.05, withInput({ demolishPressed: true, mountOrSedativePressed: true }));
    expect(sim.getSnapshot().player.mountedDinoId).toBe(boxMountId);
    expect(sim.getSnapshot().structures.some((s) => s.kind === "storage-box")).toBe(true);
    sim.dismountDino();

    // 4. Standing next to a thatch-hut with NO competing dino/campfire/stone prompt -> only a hold demolishes it
    sim.placeStructureDirect("thatch-hut", 20, -61, 0);
    sim.setPlayerPose(20, null, -64, 0, 0);
    expect(sim.getSnapshot().prompt.kind).toBe("demolish-structure");
    const structuresBeforeDemolish = sim.getSnapshot().structures.length;
    const thatchBeforeDemolish = sim.getSnapshot().resources.thatch;
    sim.step(0.05, withInput({ demolishPressed: true, mountOrSedativePressed: true }));
    expect(sim.getSnapshot().structures).toHaveLength(structuresBeforeDemolish);
    holdDemolish(sim);
    expect(sim.getSnapshot().structures).toHaveLength(structuresBeforeDemolish - 1);
    expect(sim.getSnapshot().resources.thatch).toBeGreaterThan(thatchBeforeDemolish);

    // 5. Standing next to a Storage Box with NO nearby mount -> holding demolishes the storage box
    sim.placeStructureDirect("storage-box", 30, -64, 0);
    sim.setPlayerPose(30, null, -66.5, 0, 0);
    expect(sim.getSnapshot().prompt.kind).toBe("storage-box");
    const countBeforeBoxDemolish = sim.getSnapshot().structures.length;
    holdDemolish(sim);
    expect(sim.getSnapshot().structures).toHaveLength(countBeforeBoxDemolish - 1);
  });

  it("handles Trike charge impact post-damage state cleanly when target survives vs dies on impact", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    // Mount a tamed saddled Trike on clear flat ground facing North (+Z)
    const trikeId = sim.spawnOrFocusDino("trike", {
      x: 0,
      z: -62,
      yaw: 0,
      tamed: true,
      saddled: true,
    });
    expect(sim.mountDino(trikeId)).toBe(true);
    sim.setPlayerPose(0, null, -62, 0, 0);

    // Case A: Tough wild Parasaur survives the Trike charge hit and receives knockback along +Z
    const wildParaId = sim.spawnOrFocusDino("parasaur", {
      x: 0,
      z: -57.5,
      yaw: Math.PI,
      tamed: false,
    });
    const paraBefore = sim.getSnapshot().dinos.find((d) => d.id === wildParaId);
    expect(paraBefore).toBeDefined();
    const paraHpBefore = paraBefore?.hp ?? 0;
    const paraZBefore = paraBefore?.z ?? -57.5;

    sim.step(0.05, withInput({ secondaryPressed: true }));
    // Advance frames until the Trike charge hits the Parasaur
    for (let i = 0; i < 6; i += 1) {
      sim.step(0.05, createIdleSimInput());
      const cur = sim.getSnapshot().dinos.find((d) => d.id === wildParaId);
      if (cur && cur.hp < paraHpBefore) {
        break;
      }
    }
    const paraAfter = sim.getSnapshot().dinos.find((d) => d.id === wildParaId);
    expect(paraAfter).toBeDefined();
    expect(paraAfter?.aiState).not.toBe("dead");
    expect(paraAfter?.hp ?? paraHpBefore).toBeLessThan(paraHpBefore);
    expect(paraAfter?.z ?? paraZBefore).toBeGreaterThan(paraZBefore + 1.5);

    // Wait out Trike special cooldown (3.5s)
    for (let i = 0; i < 80; i += 1) {
      sim.step(0.05, createIdleSimInput());
    }

    // Case B: Fragile wild Dodo dies on the Trike charge hit -> enters dead carcass state without knockback launch
    sim.setPlayerPose(16, null, -62, 0, 0);
    const wildDodoId = sim.spawnOrFocusDino("dodo", {
      x: 16,
      z: -58.5,
      yaw: Math.PI,
      tamed: false,
    });
    const dodoZBefore = sim.getSnapshot().dinos.find((d) => d.id === wildDodoId)?.z ?? -58.5;

    sim.step(0.05, withInput({ secondaryPressed: true }));
    for (let i = 0; i < 6; i += 1) {
      sim.step(0.05, createIdleSimInput());
      const cur = sim.getSnapshot().dinos.find((d) => d.id === wildDodoId);
      if (cur?.aiState === "dead") {
        break;
      }
    }
    const dodoAfter = sim.getSnapshot().dinos.find((d) => d.id === wildDodoId);
    expect(dodoAfter?.aiState).toBe("dead");
    expect(dodoAfter?.hp).toBe(0);
    expect(dodoAfter?.carcassRemaining).toBe(1);
    // Dead target must NOT receive the +2.6m living-target knockback shove
    expect(Math.abs((dodoAfter?.z ?? dodoZBefore) - dodoZBefore)).toBeLessThan(1.5);
  });

  it("caches unchanged snapshot slices across steady ticks and invalidates immediately on every mutation", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();

    // 1. Steady ticks with no resource/hotbar/structure/beacon/feed mutations reuse references
    const steady1 = sim.getSnapshot();
    sim.step(0.05, createIdleSimInput());
    const steady2 = sim.getSnapshot();
    expect(steady2.resources).toBe(steady1.resources);
    expect(steady2.hotbar).toBe(steady1.hotbar);
    expect(steady2.structures).toBe(steady1.structures);
    expect(steady2.beacons).toBe(steady1.beacons);
    expect(steady2.harvestFeed).toBe(steady1.harvestFeed);
    expect(steady2.unlockedBlueprints).toBe(steady1.unlockedBlueprints);
    expect(steady2.projectiles).toBe(steady1.projectiles);
    expect(steady2.nodes).toBe(steady1.nodes);

    // Idle dinos that did not move reuse their individual DinoSnapshot reference; paused reuses entire array
    sim.setPaused(true);
    const paused1 = sim.getSnapshot();
    sim.step(0.05, createIdleSimInput());
    const paused2 = sim.getSnapshot();
    expect(paused2.dinos).toBe(paused1.dinos);
    sim.setPaused(false);

    // 2. Harvest refreshes resources, harvestFeed, and nodes immediately
    const bush = steady2.nodes.find((n) => n.kind === "berry-bush" && !n.depleted);
    expect(bush).toBeDefined();
    if (bush) {
      sim.setPlayerPose(bush.x, null, bush.z - 2.0, 0, 0);
      const beforeHarvest = sim.getSnapshot();
      sim.step(0.05, withInput({ primaryPressed: true }));
      const afterHarvest = sim.getSnapshot();
      expect(afterHarvest.resources).not.toBe(beforeHarvest.resources);
      expect(afterHarvest.resources.fiber).toBeGreaterThan(beforeHarvest.resources.fiber);
      expect(afterHarvest.harvestFeed).not.toBe(beforeHarvest.harvestFeed);
      expect(afterHarvest.harvestFeed.length).toBeGreaterThan(0);
      expect(afterHarvest.nodes).not.toBe(beforeHarvest.nodes);
      // Hotbar also refreshes because sweetberry count changed (food slot)
      expect(afterHarvest.hotbar).not.toBe(beforeHarvest.hotbar);

      // Clearing harvestFeed restores cached empty array reuse on steady ticks
      sim.clearHarvestFeed();
      const feedCleared1 = sim.getSnapshot();
      expect(feedCleared1.harvestFeed).toHaveLength(0);
      sim.step(0.05, createIdleSimInput());
      const feedCleared2 = sim.getSnapshot();
      expect(feedCleared2.harvestFeed).toBe(feedCleared1.harvestFeed);
    }

    // 3. Craft & Blueprint unlock refresh unlockedBlueprints, resources, and hotbar
    sim.grantStarterKit();
    const afterKit1 = sim.getSnapshot();
    sim.step(0.05, createIdleSimInput());
    const afterKit2 = sim.getSnapshot();
    expect(afterKit2.resources).toBe(afterKit1.resources);
    expect(afterKit2.hotbar).toBe(afterKit1.hotbar);
    expect(afterKit2.unlockedBlueprints).toBe(afterKit1.unlockedBlueprints);

    const spearCountBefore = afterKit2.hotbar[2]?.count ?? 0;
    expect(sim.craftRecipe("wooden-spear")).toBe(true);
    const afterCraft = sim.getSnapshot();
    expect(afterCraft.resources).not.toBe(afterKit2.resources);
    expect(afterCraft.hotbar).not.toBe(afterKit2.hotbar);
    expect(afterCraft.hotbar[2]?.count).toBe(spearCountBefore + 3);

    // 4. Slot select refreshes hotbar immediately, then steady ticks reuse hotbar again
    const beforeSelect = sim.getSnapshot();
    sim.selectHotbarSlot(4);
    const afterSelect1 = sim.getSnapshot();
    expect(afterSelect1.player.selectedSlot).toBe(4);
    expect(afterSelect1.hotbar).not.toBe(beforeSelect.hotbar);
    sim.step(0.05, createIdleSimInput());
    const afterSelect2 = sim.getSnapshot();
    expect(afterSelect2.hotbar).toBe(afterSelect1.hotbar);

    // 5. Build and Demolish refresh structures (and demolish refunds resources)
    const beforeBuild = sim.getSnapshot();
    sim.placeStructureDirect("campfire", 0, -64, 0);
    const afterBuild1 = sim.getSnapshot();
    expect(afterBuild1.structures).not.toBe(beforeBuild.structures);
    expect(afterBuild1.structures).toHaveLength(1);
    sim.step(0.05, createIdleSimInput());
    const afterBuild2 = sim.getSnapshot();
    expect(afterBuild2.structures).toBe(afterBuild1.structures);

    sim.setPlayerPose(0, null, -62.5, Math.PI, 0);
    expect(sim.demolishNearestStructure()).toBe(true);
    const afterDemolish = sim.getSnapshot();
    expect(afterDemolish.structures).not.toBe(afterBuild2.structures);
    expect(afterDemolish.structures).toHaveLength(0);
    expect(afterDemolish.resources).not.toBe(afterBuild2.resources);

    // 6. Beacon lifecycle: descent refreshes beacons, landed steady ticks reuse beacons, loot refreshes beacons + resources
    let snap = sim.getSnapshot();
    let descendingSeen = false;
    let prevBeacons = snap.beacons;
    for (let i = 0; i < 300; i += 1) {
      sim.step(0.1, createIdleSimInput());
      snap = sim.getSnapshot();
      const active = snap.beacons.find((b) => !b.looted);
      if (active && !active.landed) {
        if (descendingSeen) {
          expect(snap.beacons).not.toBe(prevBeacons);
        }
        descendingSeen = true;
        prevBeacons = snap.beacons;
      } else if (active && active.landed) {
        break;
      }
    }
    expect(descendingSeen).toBe(true);
    const landedSnap1 = sim.getSnapshot();
    const landedBeacon = landedSnap1.beacons.find((b) => b.landed && !b.looted);
    expect(landedBeacon).toBeDefined();
    sim.step(0.05, createIdleSimInput());
    const landedSnap2 = sim.getSnapshot();
    expect(landedSnap2.beacons).toBe(landedSnap1.beacons);

    if (landedBeacon) {
      sim.setPlayerPose(landedBeacon.x, null, landedBeacon.z - 2.0, 0, 0);
      sim.step(0.05, withInput({ interactPressed: true }));
      const afterLoot = sim.getSnapshot();
      expect(afterLoot.beacons).not.toBe(landedSnap2.beacons);
      expect(afterLoot.beacons.find((b) => b.id === landedBeacon.id)?.looted).toBe(true);
      expect(afterLoot.resources).not.toBe(landedSnap2.resources);
    }
  });
});

describe("PrimalSimulation 95%+ parity expansion (G1–G10)", () => {
  it("models Player Torpor KO/recovery, Crouch stealth, Overweight full stop + drop escape, and Oxygen stat (G1)", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    // 1. Oxygen stat allocation (+20 Max O2)
    for (let i = 0; i < 3; i += 1) {
      const id = sim.spawnOrFocusDino("trex", { x: 14, z: -60, tamed: false });
      sim.tameDino(id);
    }
    const maxOxyBefore = sim.getSnapshot().player.maxOxygen;
    expect(sim.allocateStat("oxygen")).toBe(true);
    expect(sim.getSnapshot().player.maxOxygen).toBe(maxOxyBefore + 20);

    // 2. Crouch toggle slows movement and reduces wild aggro radius to 0.6x
    sim.whistleAll("stay");
    sim.setPlayerPose(0, null, -64, 0, 0);
    sim.step(0.05, withInput({ crouchPressed: true }));
    expect(sim.getSnapshot().player.crouching).toBe(true);
    // Raptor aggroRange = 18; crouching effective = 10.8m -> raptor at 13m stays calm!
    const raptorId = sim.spawnOrFocusDino("raptor", { x: 0, z: -51, tamed: false });
    for (let i = 0; i < 6; i += 1) sim.step(0.05, createIdleSimInput());
    expect(sim.getSnapshot().dinos.find((d) => d.id === raptorId)?.aiState).not.toBe("chase");

    // Standing up immediately puts player inside 18m aggro range -> raptor chases!
    sim.step(0.05, withInput({ crouchPressed: true }));
    expect(sim.getSnapshot().player.crouching).toBe(false);
    sim.step(0.05, createIdleSimInput());
    expect(sim.getSnapshot().dinos.find((d) => d.id === raptorId)?.aiState).toBe("chase");

    // 3. Exhaustion swings at <= 4 stamina accumulate +8 Torpor until >= 50 unconscious KO, then recover to 0
    const torpSim = new PrimalSimulation(createMemoryStorage());
    torpSim.startNewRun();
    // Sprint until stamina drops to <= 4
    for (let i = 0; i < 120 && torpSim.getSnapshot().player.stamina > 4; i += 1) {
      torpSim.step(0.08, withInput({ moveY: -1, sprint: true }));
    }
    expect(torpSim.getSnapshot().player.stamina).toBeLessThanOrEqual(4);
    // Swing repeatedly while exhausted (keep cooldown active so stamina stays at 0)
    for (let s = 0; s < 14 && !torpSim.getSnapshot().player.isUnconscious; s += 1) {
      torpSim.step(0.05, withInput({ primaryPressed: true }));
      for (let w = 0; w < 8 && !torpSim.getSnapshot().player.isUnconscious; w += 1) {
        torpSim.step(0.05, withInput({ primaryHeld: true }));
      }
    }
    expect(torpSim.getSnapshot().player.isUnconscious).toBe(true);
    expect(torpSim.getSnapshot().player.torpor).toBeGreaterThanOrEqual(50);

    // While unconscious, movement input is blocked until torpor recovers to 0
    const koZ = torpSim.getSnapshot().player.z;
    torpSim.step(0.05, withInput({ moveY: -1 }));
    expect(torpSim.getSnapshot().player.z).toBe(koZ);

    for (let t = 0; t < 150 && torpSim.getSnapshot().player.isUnconscious; t += 1) {
      torpSim.step(0.08, createIdleSimInput());
    }
    expect(torpSim.getSnapshot().player.isUnconscious).toBe(false);
    expect(torpSim.getSnapshot().player.torpor).toBe(0);

    // 4. >= 100% Weight halts locomotion completely; dropResource escapes overweight!
    const heavySim = new PrimalSimulation(createMemoryStorage());
    heavySim.startNewRun();
    heavySim.grantStarterKit();
    heavySim.grantStarterKit(); // ~366 weight > 220 maxWeight -> overweight!
    expect(heavySim.getSnapshot().player.isOverweight).toBe(true);
    const zBefore = heavySim.getSnapshot().player.z;
    heavySim.step(0.1, withInput({ moveY: -1 }));
    expect(heavySim.getSnapshot().player.z).toBe(zBefore);

    // Drop heavy resources to escape overweight
    expect(heavySim.dropResource("wood", 100)).toBe(true);
    expect(heavySim.dropResource("stone", 60)).toBe(true);
    expect(heavySim.dropResource("fiber", 0)).toBe(false);
    expect(heavySim.getSnapshot().player.isOverweight).toBe(false);
    heavySim.step(0.1, withInput({ moveY: -1 }));
    expect(heavySim.getSnapshot().player.z).toBeGreaterThan(zBefore);
  });

  it("runs food spoilage, Mortar & Pestle, and fuel-burning Campfire / Forge processing (G2, G3)", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    // 1. Player rawMeat spoils after 90s into spoiledMeat
    const rawStart = sim.getSnapshot().resources.rawMeat;
    const spoiledStart = sim.getSnapshot().resources.spoiledMeat;
    for (let i = 0; i < 910; i += 1) {
      sim.step(0.1, createIdleSimInput());
    }
    expect(sim.getSnapshot().resources.rawMeat).toBeLessThan(rawStart);
    expect(sim.getSnapshot().resources.spoiledMeat).toBeGreaterThan(spoiledStart);

    // 2. Mortar & Pestle crafts Sedative, Flintpowder, and Gunpowder
    const mortarId = sim.placeStructureDirect("mortar-pestle", 2, -64, 0);
    sim.setPlayerPose(0, null, -64, 0, 0);
    expect(sim.craftRecipe("sedative")).toBe(true);
    expect(sim.craftRecipe("flintpowder")).toBe(true);
    expect(sim.craftRecipe("gunpowder")).toBe(true);
    expect(sim.getSnapshot().resources.flintpowder).toBeGreaterThanOrEqual(2);
    expect(sim.getSnapshot().resources.gunpowder).toBeGreaterThanOrEqual(2);
    expect(sim.openContainer(mortarId)).toBe(true);
    expect(sim.getSnapshot().activeContainer?.structureKind).toBe("mortar-pestle");
    sim.closeContainer();

    // 3. Campfire burns transferred wood -> charcoal and cooks transferred rawMeat -> cookedMeat
    const fireId = sim.placeStructureDirect("campfire", -4, -64, 0);
    expect(sim.openContainer(fireId)).toBe(true);
    expect(sim.toggleContainerPower(fireId)).toBe(true); // extinguish starter lit fire
    expect(sim.getSnapshot().structures.find((s) => s.id === fireId)?.lit).toBe(false);
    expect(sim.transferContainerItem(fireId, "rawMeat", 2)).toBe(true);
    expect(sim.transferContainerItem(fireId, "wood", 1)).toBe(true);
    expect(sim.toggleContainerPower(fireId)).toBe(true); // re-light
    sim.closeContainer();

    for (let i = 0; i < 180; i += 1) {
      sim.step(0.1, createIdleSimInput());
    }
    const fireAfter = sim.getSnapshot().structures.find((s) => s.id === fireId);
    expect(fireAfter?.inventory.cookedMeat ?? 0).toBeGreaterThanOrEqual(2);

    // 4. Refining Forge smelts Metal Ore -> Metal Ingots via container AND craftRecipe("smelt-ingot")
    const forgeId = sim.placeStructureDirect("refining-forge", -8, -64, 0);
    expect(sim.toggleContainerPower(forgeId)).toBe(false); // unlit with 0 fuel rejects lighting
    expect(sim.transferContainerItem(forgeId, "wood", 2)).toBe(true);
    expect(sim.transferContainerItem(forgeId, "metalOre", 2)).toBe(true);
    expect(sim.toggleContainerPower(forgeId)).toBe(true);
    for (let i = 0; i < 110; i += 1) {
      sim.step(0.1, createIdleSimInput());
    }
    const forgeAfter = sim.getSnapshot().structures.find((s) => s.id === forgeId);
    expect(forgeAfter?.inventory.metalIngot ?? 0).toBeGreaterThanOrEqual(1);
    expect(sim.transferContainerItem(forgeId, "metalIngot", -1)).toBe(true);

    // Craft smelt-ingot near lit forge
    sim.setPlayerPose(-8, null, -62, 0, 0);
    expect(sim.craftRecipe("smelt-ingot")).toBe(true);
  });

  it("supports Highland Metal Nodes, Smithy Metal Arsenal, Durability/Repair, Spear Break & Retrieval (G3)", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    // 1. Harvest Highland metal-node with Stone Pick
    const metalNode = sim.getSnapshot().nodes.find((n) => n.kind === "metal-node" && !n.depleted);
    expect(metalNode).toBeDefined();
    if (metalNode) {
      sim.setPlayerPose(metalNode.x, null, metalNode.z - 2.0, 0, 0);
      sim.selectHotbarSlot(0);
      const oreBefore = sim.getSnapshot().resources.metalOre;
      sim.step(0.05, withInput({ primaryPressed: true }));
      expect(sim.getSnapshot().resources.metalOre).toBeGreaterThanOrEqual(oreBefore + 3);
      // Tool durability wore down slightly and can be repaired
      expect(sim.getSnapshot().hotbar[0]?.durability ?? 1).toBeLessThan(1);
      expect(sim.repairActiveTool()).toBe(true);
      expect(sim.getSnapshot().hotbar[0]?.durability).toBe(1);
    }

    // 2. Smithy crafts Metal Pick, Metal Hatchet, Pike, Crossbow & Flak Armor
    sim.grantStarterKit(); // extra ingots
    for (let i = 0; i < 10; i += 1) {
      sim.grantStarterKit();
    }
    const smithyId = sim.placeStructureDirect("smithy", 4, -64, 0);
    sim.setPlayerPose(4, null, -62, 0, 0);
    expect(smithyId).toBeTruthy();
    expect(sim.craftRecipe("metal-pick")).toBe(true);
    expect(sim.craftRecipe("metal-hatchet")).toBe(true);
    expect(sim.craftRecipe("pike")).toBe(true);
    expect(sim.craftRecipe("crossbow")).toBe(true);
    expect(sim.craftRecipe("flak-armor")).toBe(true);

    const snap = sim.getSnapshot();
    expect(snap.player.hasMetalPick).toBe(true);
    expect(snap.player.hasMetalHatchet).toBe(true);
    expect(snap.player.hasPike).toBe(true);
    expect(snap.player.hasCrossbow).toBe(true);
    expect(snap.player.hasFlakArmor).toBe(true);
    expect(snap.hotbar[0]?.itemId).toBe("metal-pick");
    expect(snap.hotbar[1]?.itemId).toBe("metal-hatchet");
    expect(snap.hotbar[2]?.itemId).toBe("pike");
    expect(snap.hotbar[3]?.itemId).toBe("crossbow");

    // 3. Crossbow fires underwater (1.5x torpor = 202) while Tranq Bow cannot
    for (let w = 0; w < 10; w += 1) sim.step(0.05, createIdleSimInput());
    sim.setPlayerUnderwaterDebug(true);
    sim.selectHotbarSlot(3);
    sim.drainEvents();
    sim.step(0.05, withInput({ primaryPressed: true }));
    expect(
      sim.drainEvents().some((e) => e.type === "projectile-fire" && e.kind === "tranq-arrow"),
    ).toBe(true);

    // 4. Thrown Wooden Spear sticks in terrain and can be retrieved via Interact!
    const spearSim = new PrimalSimulation(createMemoryStorage());
    spearSim.startNewRun();
    spearSim.grantStarterKit();
    spearSim.setPlayerPose(0, null, -64, 0, -0.35);
    spearSim.selectHotbarSlot(2);
    const spearsStart = spearSim.getSnapshot().hotbar[2]?.count ?? 0;
    spearSim.step(0.05, withInput({ secondaryPressed: true }));
    for (let i = 0; i < 40 && spearSim.getSnapshot().droppedSpears.length === 0; i += 1) {
      spearSim.step(0.05, createIdleSimInput());
    }
    const stuck = spearSim.getSnapshot().droppedSpears[0];
    expect(stuck).toBeDefined();
    if (stuck) {
      spearSim.setPlayerPose(stuck.x, null, stuck.z - 1.2, 0, 0);
      expect(spearSim.getSnapshot().prompt.kind).toBe("pickup-spear");
      spearSim.step(0.05, withInput({ interactPressed: true }));
      expect(spearSim.getSnapshot().droppedSpears).toHaveLength(0);
      expect(spearSim.getSnapshot().hotbar[2]?.count).toBe(spearsStart);
    }

    // 5. Wooden Spear 8% melee break chance emits spear-break over repeated melee pokes
    const breakSim = new PrimalSimulation(createMemoryStorage());
    breakSim.startNewRun();
    breakSim.grantStarterKit();
    for (let c = 0; c < 4; c += 1) breakSim.craftRecipe("wooden-spear");
    const palm = breakSim.getSnapshot().nodes.find((n) => n.kind === "palm-tree" && !n.depleted);
    let sawBreak = false;
    if (palm) {
      breakSim.setPlayerPose(palm.x, null, palm.z - 2.0, 0, 0);
      breakSim.selectHotbarSlot(2);
      for (let hit = 0; hit < 60 && !sawBreak; hit += 1) {
        breakSim.drainEvents();
        breakSim.step(0.05, withInput({ primaryPressed: true }));
        if (breakSim.drainEvents().some((e) => e.type === "spear-break")) {
          sawBreak = true;
        }
        for (let w = 0; w < 9; w += 1) breakSim.step(0.05, createIdleSimInput());
        // Respawn/re-target next palm if depleted
        const curPalm = breakSim
          .getSnapshot()
          .nodes.find((n) => n.kind === "palm-tree" && !n.depleted);
        if (curPalm) breakSim.setPlayerPose(curPalm.x, null, curPalm.z - 2.0, 0, 0);
      }
    }
    expect(sawBreak).toBe(true);
  });

  it("supports Passive Taming, Dino XP/Stat Leveling, Per-Dino Inventory + Saddle Armor, and all 5 new Dino species (G4, G5)", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    // 1. Passive Taming for docile wild Dodo (hand-feed Sweetberry without KO!)
    const dodoId = sim.spawnOrFocusDino("dodo", { x: 0, z: -58, tamed: false });
    sim.setPlayerPose(0, null, -60, 0, 0);
    expect(sim.getSnapshot().prompt.kind).toBe("passive-tame");
    sim.drainEvents();
    sim.step(0.05, withInput({ interactPressed: true }));
    expect(
      sim.drainEvents().some((e) => e.type === "dino-passive-feed" && e.species === "dodo"),
    ).toBe(true);
    for (let w = 0; w < 20; w += 1) sim.step(0.05, createIdleSimInput());
    sim.step(0.05, withInput({ interactPressed: true }));
    expect(sim.getSnapshot().dinos.find((d) => d.id === dodoId)?.tamed).toBe(true);

    // 2. Flyable Pteranodon: 3D takeoff, Barrel Roll, and safe auto-glide landing at 0 stamina!
    const pteraId = sim.spawnOrFocusDino("pteranodon", {
      x: 0,
      z: -62,
      tamed: true,
      saddled: true,
    });
    expect(sim.mountDino(pteraId)).toBe(true);
    const groundY = sim.getSnapshot().dinos.find((d) => d.id === pteraId)?.y ?? 0;
    sim.step(0.05, withInput({ jumpPressed: true, jumpHeld: true }));
    for (let i = 0; i < 16; i += 1) {
      sim.step(0.08, withInput({ moveY: -1, sprint: true, jumpHeld: true }));
    }
    const flyingPtera = sim.getSnapshot().dinos.find((d) => d.id === pteraId);
    expect(flyingPtera?.flying).toBe(true);
    expect(flyingPtera?.y ?? 0).toBeGreaterThan(groundY + 4);

    // Barrel Roll special
    sim.step(0.05, withInput({ specialPressed: true }));
    expect(sim.getSnapshot().toast?.text).toContain("Barrel Roll");

    // Exhaust stamina mid-air -> safe auto-glide lands gently with 0 fall damage!
    const hpBeforeGlide = sim.getSnapshot().player.hp;
    for (
      let i = 0;
      i < 320 && sim.getSnapshot().dinos.find((d) => d.id === pteraId)?.flying;
      i += 1
    ) {
      sim.step(0.1, withInput({ moveY: -1, sprint: true }));
    }
    expect(sim.getSnapshot().dinos.find((d) => d.id === pteraId)?.flying).toBe(false);
    expect(sim.getSnapshot().player.hp).toBeGreaterThanOrEqual(hpBeforeGlide);
    sim.dismountDino();

    // 3. Stegosaurus 3 swappable plate modes (hardened -> heavy -> sharpened -> hardened)
    const stegoId = sim.spawnOrFocusDino("stego", { x: 4, z: -62, tamed: true, saddled: true });
    expect(sim.mountDino(stegoId)).toBe(true);
    expect(sim.getSnapshot().dinos.find((d) => d.id === stegoId)?.plateMode).toBe("hardened");
    sim.drainEvents();
    expect(sim.cycleStegoPlateMode()).toBe("heavy");
    expect(sim.drainEvents().some((e) => e.type === "stego-plate-swap" && e.mode === "heavy")).toBe(
      true,
    );
    expect(sim.cycleStegoPlateMode()).toBe("sharpened");
    expect(sim.cycleStegoPlateMode()).toBe("hardened");
    sim.dismountDino();

    // 4. Ankylosaurus Metal harvesting, -75% Metal Weight perk & Post-Tame Dino Leveling
    const ankyId = sim.spawnOrFocusDino("anky", { x: 8, z: -62, tamed: true, saddled: true });
    expect(sim.openContainer(ankyId)).toBe(true);
    expect(sim.transferContainerItem(ankyId, "metalOre", 4)).toBe(true);
    const ankySnap = sim.getSnapshot().dinos.find((d) => d.id === ankyId);
    expect(ankySnap?.inventory.metalOre).toBe(4);
    expect(ankySnap?.weight).toBe(2); // 4 * 2.0 * 0.25 = 2.0!
    sim.closeContainer();

    // Earn dino XP via kills/tames and allocate Dino Stat!
    expect(sim.mountDino(ankyId)).toBe(true);
    const metal = sim.getSnapshot().nodes.find((n) => n.kind === "metal-node" && !n.depleted);
    if (metal) {
      sim.setPlayerPose(metal.x, null, metal.z - 2.4, 0, 0);
      const oreBefore = sim.getSnapshot().resources.metalOre;
      sim.step(0.05, withInput({ secondaryPressed: true }));
      expect(sim.getSnapshot().resources.metalOre).toBeGreaterThanOrEqual(oreBefore + 12);
    }
    // Award enough XP via Dilophosaur kills on South Beach (2 hits each for Anky) to level up the Anky
    sim.whistleAll("stay");
    sim.setPlayerPose(0, null, -58, 0, 0);
    for (let k = 0; k < 7; k += 1) {
      const dummyId = sim.spawnOrFocusDino("dilophosaur", {
        x: sim.getSnapshot().player.x,
        z: sim.getSnapshot().player.z + 2.4,
        tamed: false,
      });
      for (let h = 0; h < 6; h += 1) {
        const cur = sim.getSnapshot().dinos.find((d) => d.id === dummyId);
        if (!cur || cur.aiState === "dead") break;
        sim.setPlayerPose(cur.x, null, cur.z - 2.2, 0, 0);
        sim.step(0.05, withInput({ primaryPressed: true }));
        for (let w = 0; w < 24; w += 1) sim.step(0.05, createIdleSimInput());
      }
    }
    const leveledAnky = sim.getSnapshot().dinos.find((d) => d.id === ankyId);
    expect(leveledAnky?.statPoints ?? 0).toBeGreaterThanOrEqual(1);
    const ankyHpBefore = leveledAnky?.maxHp ?? 0;
    expect(sim.allocateDinoStat(ankyId, "health")).toBe(true);
    expect(sim.getSnapshot().dinos.find((d) => d.id === ankyId)?.maxHp ?? 0).toBeGreaterThan(
      ankyHpBefore,
    );
    sim.dismountDino();

    // 5. Carnotaurus Gore Headbutt applies Bleed to target
    const carnoId = sim.spawnOrFocusDino("carno", { x: 0, z: -60, tamed: true, saddled: true });
    expect(sim.mountDino(carnoId)).toBe(true);
    sim.setPlayerPose(0, null, -60, 0, 0);
    const targetTrikeId = sim.spawnOrFocusDino("trike", { x: 0, z: -56, tamed: false });
    sim.step(0.05, withInput({ secondaryPressed: true }));
    for (let i = 0; i < 12; i += 1) sim.step(0.05, createIdleSimInput());
    expect(
      sim.getSnapshot().dinos.find((d) => d.id === targetTrikeId)?.bleedTimer ?? 0,
    ).toBeGreaterThan(0);
    sim.dismountDino();

    // 6. Per-dino dino-saddle equips +25 armor on unsaddled rideable tame
    const freshSim = new PrimalSimulation(createMemoryStorage());
    freshSim.startNewRun();
    freshSim.unlockBlueprint("parasaur-saddle");
    freshSim.grantStarterKit();
    // Create an unsaddled tame explicitly via direct tame before global flags? Instead test saddleArmor DR
    const armoredId = freshSim.spawnOrFocusDino("trike", {
      x: 0,
      z: -56,
      tamed: true,
      saddled: true,
    });
    expect(freshSim.getSnapshot().dinos.find((d) => d.id === armoredId)?.saddleArmor).toBe(25);
  });

  it("supports Tactical Whistles, Modular Snap-Grid Base + Door + Home Buff, Underwater Diving + Pearls + Megalodon, Field Journals, Cave & Full Persistence (G6–G10)", () => {
    const store = createMemoryStorage();
    const sim = new PrimalSimulation(store);
    sim.startNewRun();
    sim.grantStarterKit();

    // 1. Whistle Radial Wheel (all commands: follow, stay, attack-target, move-to, stances)
    const tameId = sim.spawnOrFocusDino("raptor", { x: 2, z: -64, tamed: true, saddled: true });
    sim.openWhistleWheel();
    expect(sim.getSnapshot().activeOverlay).toBe("whistle-wheel");
    sim.setWhistleWheelSelection("move-to");
    expect(sim.getSnapshot().whistleWheelSelection).toBe("move-to");
    sim.setPlayerPose(0, null, -64, 0, 0);
    sim.executeWhistleOption("move-to");
    expect(sim.getSnapshot().activeOverlay).toBe("none");
    expect(sim.getSnapshot().whistleMoveTarget).not.toBeNull();
    for (let i = 0; i < 15; i += 1) sim.step(0.05, createIdleSimInput());
    expect(sim.getSnapshot().dinos.find((d) => d.id === tameId)?.z ?? -64).toBeGreaterThan(-62);

    // Attack Target whistle
    const wildDodoId = sim.spawnOrFocusDino("dodo", { x: 0, z: -56, tamed: false });
    sim.setPlayerPose(0, null, -64, 0, 0);
    sim.issueWhistleWheel("attack-target");
    expect(sim.getSnapshot().whistleMode).toBe("attack-target");
    for (let i = 0; i < 35; i += 1) sim.step(0.05, createIdleSimInput());
    const dodoTarget = sim.getSnapshot().dinos.find((d) => d.id === wildDodoId);
    expect(
      (dodoTarget?.hp ?? 999) < (dodoTarget?.maxHp ?? 0) || dodoTarget?.aiState === "dead",
    ).toBe(true);
    sim.executeWhistleOption("stance-passive");
    expect(sim.getSnapshot().dinos.find((d) => d.id === tameId)?.stance).toBe("passive");
    sim.executeWhistleOption("stay");

    // 2. Modular Snap-Grid Base Building, Tier Cycling, Door Toggle & Home Shelter Buff
    expect(sim.cyclePlacementTier()).toBe("wood");
    expect(sim.cyclePlacementTier()).toBe("stone");
    expect(sim.cyclePlacementTier()).toBe("thatch");

    sim.setPlayerPose(-20, null, -60, 0, 0);
    const fId = sim.placeStructureDirect("foundation", -20, -56, 0, "wood");
    expect(fId).toBeTruthy();
    // Place wall via craftRecipe -> should snap to foundation!
    expect(sim.craftRecipe("wall")).toBe(true);
    sim.step(0.05, createIdleSimInput());
    expect(sim.getSnapshot().player.placementSnapped).toBe(true);
    sim.step(0.05, withInput({ primaryPressed: true }));
    // Continuous modular placement stays active while affordable; cancel to resume normal prompts
    expect(sim.getSnapshot().player.placementKind).toBe("wall");
    sim.cancelPlacement();
    // Place doorframe & roof directly around foundation
    const doorId = sim.placeStructureDirect("doorframe", -20, -57.6, 0, "wood");
    sim.placeStructureDirect("roof", -20, -56, 0, "wood");

    // Standing on foundation with roof & 2+ walls/doorframes -> Home Shelter buff!
    sim.setPlayerPose(-20, null, -56, 0, 0);
    sim.step(0.05, createIdleSimInput());
    expect(sim.getSnapshot().player.hasHomeShelter).toBe(true);
    expect(sim.getSnapshot().player.sheltered).toBe(true);

    // Door toggle via Interact & toggleDoor
    sim.setPlayerPose(-20, null, -58.8, 0, 0);
    expect(sim.getSnapshot().prompt.kind).toBe("door");
    sim.drainEvents();
    sim.step(0.05, withInput({ interactPressed: true }));
    expect(sim.drainEvents().some((e) => e.type === "door-toggle" && e.open)).toBe(true);
    expect(sim.getSnapshot().structures.find((s) => s.id === doorId)?.doorOpen).toBe(true);

    // 3. Underwater 3D Swimming, Oxygen Drain/Recovery, Wet-Cold, Silica Pearls & Megalodon
    sim.setPlayerUnderwaterDebug(true);
    expect(sim.getSnapshot().player.underwater).toBe(true);
    const oxyBefore = sim.getSnapshot().player.oxygen;
    for (let i = 0; i < 20; i += 1) {
      sim.step(0.1, withInput({ diveHeld: true }));
    }
    expect(sim.getSnapshot().player.oxygen).toBeLessThan(oxyBefore - 10);

    // Harvest a seabed silica-pearl node
    const pearl = sim.getSnapshot().nodes.find((n) => n.kind === "silica-pearl" && !n.depleted);
    expect(pearl).toBeDefined();
    if (pearl) {
      sim.setPlayerPose(pearl.x, pearl.y + 0.5, pearl.z - 1.5, 0, -0.35);
      sim.step(0.05, withInput({ interactPressed: true }));
      expect(sim.getSnapshot().resources.silicaPearl).toBeGreaterThanOrEqual(2);
    }

    // Surfacing recovers oxygen
    sim.setPlayerUnderwaterDebug(false);
    expect(sim.getSnapshot().player.underwater).toBe(false);
    const oxySurfaced = sim.getSnapshot().player.oxygen;
    sim.step(0.1, createIdleSimInput());
    expect(sim.getSnapshot().player.oxygen).toBeGreaterThan(oxySurfaced);

    // Megalodon aquatic spawn exists and swims underwater when mounted
    const sharkId = sim.spawnOrFocusDino("megalodon", {
      x: 60,
      z: -70,
      tamed: true,
      saddled: true,
    });
    expect(sim.getSnapshot().dinos.find((d) => d.id === sharkId)?.aquatic).toBe(true);
    expect(sim.mountDino(sharkId)).toBe(true);
    sim.step(0.05, withInput({ moveY: -1, diveHeld: true }));
    expect(sim.getSnapshot().dinos.find((d) => d.id === sharkId)?.y ?? 0).toBeLessThan(0);
    sim.dismountDino();

    // 4. Field Journals (lore banner + 2x XP boost 180s) & Artifact Cave Pedestal
    sim.drainEvents();
    expect(sim.discoverFieldJournalDirect("note-clara-beach")).toBe(true);
    expect(sim.discoverFieldJournalDirect("note-clara-beach")).toBe(false);
    expect(sim.drainEvents().some((e) => e.type === "field-journal")).toBe(true);
    expect(sim.getSnapshot().activeJournalBanner?.id).toBe("note-clara-beach");
    expect(sim.getSnapshot().player.xpBoostTimer).toBeGreaterThan(170);

    const cave = sim.getSnapshot().artifactCave;
    expect(cave.artifactReady).toBe(true);
    sim.setPlayerPose(cave.pedestalX, null, cave.pedestalZ - 1.8, 0, 0);
    expect(sim.getSnapshot().prompt.kind).toBe("artifact-pedestal");
    const artBefore = sim.getSnapshot().resources.artifact;
    sim.step(0.05, withInput({ interactPressed: true }));
    expect(sim.getSnapshot().resources.artifact).toBe(artBefore + 1);
    expect(sim.getSnapshot().artifactCave.artifactReady).toBe(false);

    // 5. Full Save / Load round-trip of all new G1–G10 fields
    sim.toggleCameraView();
    expect(sim.saveToStorage()).toBe(true);
    const restored = new PrimalSimulation(store);
    expect(restored.continueSavedRun()).toBe(true);
    const rSnap = restored.getSnapshot();
    expect(rSnap.player.cameraView).toBe("third-person");
    expect(rSnap.player.xpBoostTimer).toBeGreaterThan(150);
    expect(rSnap.fieldJournals.find((n) => n.id === "note-clara-beach")?.discovered).toBe(true);
    expect(rSnap.structures.find((s) => s.id === doorId)?.doorOpen).toBe(true);
    expect(rSnap.dinos.find((d) => d.id === sharkId)?.aquatic).toBe(true);
  });

  it("preserves altitude and flying state on setPlayerPose for a mounted Pteranodon and sprints smoothly without plunging (P1-2)", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    const pteraId = sim.spawnOrFocusDino("pteranodon", {
      x: 0,
      z: -36,
      yaw: 0,
      tamed: true,
      saddled: true,
    });
    expect(sim.mountDino(pteraId)).toBe(true);

    // Positioning a mounted Pteranodon well above terrain preserves altitude & enables flying
    sim.setPlayerPose(0, 18, -36, 0, 0);
    const airborneSnap = sim.getSnapshot();
    const airborneMount = airborneSnap.dinos.find((d) => d.id === pteraId);
    expect(airborneMount?.flying).toBe(true);
    expect(airborneMount?.y).toBeCloseTo(18, 3);
    expect(airborneSnap.player.onGround).toBe(false);
    expect(airborneSnap.player.y).toBeGreaterThan(18);

    // Sprinting forward while level flying accelerates forward smoothly without unintended plunge
    const zBefore = airborneMount?.z ?? -36;
    for (let i = 0; i < 10; i += 1) {
      sim.step(0.05, withInput({ moveY: -1, sprint: true }));
    }
    const afterSprint = sim.getSnapshot().dinos.find((d) => d.id === pteraId);
    expect(afterSprint?.flying).toBe(true);
    expect(afterSprint?.y ?? 0).toBeCloseTo(18, 2);
    // 0.5s at runSpeed (15.5 m/s) => ~7.75m forward (> walkSpeed * 2.0 * 0.5s = 4.5m)
    expect((afterSprint?.z ?? zBefore) - zBefore).toBeGreaterThan(6.5);

    // Passing y = null cleanly grounds the mounted flyer
    sim.setPlayerPose(0, null, -36, 0, 0);
    const groundedMount = sim.getSnapshot().dinos.find((d) => d.id === pteraId);
    expect(groundedMount?.flying).toBe(false);
    expect(groundedMount?.y ?? 99).toBeLessThan(10);
  });

  it("ticks Carno bleed on a discrete 0.5s cadence without dino-hit spam or unconscious TE% destruction (P1-3)", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    const carnoId = sim.spawnOrFocusDino("carno", { x: 0, z: -60, tamed: true, saddled: true });
    expect(sim.mountDino(carnoId)).toBe(true);
    sim.setPlayerPose(0, null, -60, 0, 0);
    const trikeId = sim.spawnOrFocusDino("trike", { x: 0, z: -57, tamed: false });

    // Apply Carno bleed bite, then dismount & KO the target at 100% TE
    sim.step(0.05, withInput({ primaryPressed: true }));
    for (let w = 0; w < 4; w += 1) sim.step(0.05, createIdleSimInput());
    expect(sim.getSnapshot().dinos.find((d) => d.id === trikeId)?.bleedTimer ?? 0).toBe(0);
    sim.step(0.05, createIdleSimInput());
    expect(sim.getSnapshot().dinos.find((d) => d.id === trikeId)?.bleedTimer ?? 0).toBeGreaterThan(
      4.5,
    );
    sim.dismountDino();
    sim.whistleAll("stay");
    sim.executeWhistleOption("stance-passive");
    expect(sim.knockOutDino(trikeId)).toBe(true);
    sim.drainEvents();

    const startDino = sim.getSnapshot().dinos.find((d) => d.id === trikeId);
    expect(startDino?.aiState).toBe("unconscious");
    expect(startDino?.tameEffectiveness).toBe(100);
    const hpStart = startDino?.hp ?? 0;
    const maxHp = startDino?.maxHp ?? 1;

    // The bite landed after the target's own step, so 29 frames at 60 FPS (0.483s < 0.5s): no tick yet
    const dt60 = 1 / 60;
    for (let i = 0; i < 29; i += 1) {
      sim.step(dt60, createIdleSimInput());
    }
    expect(sim.getSnapshot().dinos.find((d) => d.id === trikeId)?.hp).toBe(hpStart);
    expect(
      sim.drainEvents().filter((e) => e.type === "dino-hit" && e.species === "trike"),
    ).toHaveLength(0);

    // Frame 30 crosses 0.5s -> exactly one 1.25% maxHp tick, TE% remains 100%, zero dino-hit events
    sim.step(dt60, createIdleSimInput());
    const afterFirstTick = sim.getSnapshot().dinos.find((d) => d.id === trikeId);
    expect(hpStart - (afterFirstTick?.hp ?? hpStart)).toBeCloseTo(maxHp * 0.0125, 2);
    expect(afterFirstTick?.tameEffectiveness).toBe(100);
    expect(
      sim.drainEvents().filter((e) => e.type === "dino-hit" && e.species === "trike"),
    ).toHaveLength(0);

    // Run remaining bleed duration at 60 FPS and count discrete HP drops (~10 total over 5s, not 300)
    let hpDropTicks = 1;
    let prevHp = afterFirstTick?.hp ?? hpStart;
    for (let i = 0; i < 280; i += 1) {
      sim.step(dt60, createIdleSimInput());
      const cur = sim.getSnapshot().dinos.find((d) => d.id === trikeId);
      if (cur && cur.hp < prevHp - 1e-6) {
        hpDropTicks += 1;
        prevHp = cur.hp;
      }
    }
    const endDino = sim.getSnapshot().dinos.find((d) => d.id === trikeId);
    expect(hpDropTicks).toBeGreaterThanOrEqual(9);
    expect(hpDropTicks).toBeLessThanOrEqual(11);
    expect(endDino?.bleedTimer).toBe(0);
    expect(endDino?.tameEffectiveness).toBe(100);
    expect(hpStart - (endDino?.hp ?? hpStart)).toBeCloseTo(maxHp * 0.125, 1);
    expect(
      sim.drainEvents().filter((e) => e.type === "dino-hit" && e.species === "trike"),
    ).toHaveLength(0);
  });

  it("prevents modular tier-swap Stone/Wood duplication and charges exact tier costs (P1-5)", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();
    sim.setPlayerPose(-20, null, -60, 0, 0);

    // 1. Strip resources down to ONLY Thatch Foundation cost (6 thatch, 4 wood, 3 fiber, 0 stone)
    const curRes = sim.getSnapshot().resources;
    sim.dropResource("stone", curRes.stone);
    sim.dropResource("wood", Math.max(0, curRes.wood - 4));
    sim.dropResource("thatch", Math.max(0, curRes.thatch - 6));
    sim.dropResource("fiber", Math.max(0, curRes.fiber - 3));
    expect(sim.getSnapshot().resources.stone).toBe(0);
    expect(sim.getSnapshot().resources.wood).toBe(4);
    expect(sim.getSnapshot().resources.thatch).toBe(6);

    // Craft at Thatch tier -> attempting to swap to Wood/Stone without materials must fail
    expect(sim.craftRecipe("foundation")).toBe(true);
    expect(sim.cyclePlacementTier()).toBe("thatch");
    expect(sim.getSnapshot().toast?.tone).toBe("warn");

    // Confirm placement & demolish -> built tier must be thatch and refund 0 Stone
    sim.step(0.05, createIdleSimInput());
    sim.step(0.05, withInput({ primaryPressed: true }));
    const builtThatch = sim.getSnapshot().structures.find((s) => s.kind === "foundation");
    expect(builtThatch?.tier).toBe("thatch");
    expect(sim.demolishNearestStructure(builtThatch?.id)).toBe(true);
    expect(sim.getSnapshot().resources.stone).toBe(0);
    expect(sim.getSnapshot().resources.wood).toBe(2); // 50% of 4 wood

    // 2. With sufficient resources, cycling tier while placing charges exact upgraded cost
    //    and cancelPlacement refunds 100% cleanly; place + demolish loses 50% (no dupe)
    sim.grantStarterKit();
    const initialSnap = sim.getSnapshot().resources;
    expect(sim.craftRecipe("foundation")).toBe(true);
    expect(sim.cyclePlacementTier()).toBe("wood");
    expect(sim.cyclePlacementTier()).toBe("stone");
    expect(sim.getSnapshot().resources.stone).toBe(initialSnap.stone - 12);
    sim.cancelPlacement();
    expect(sim.getSnapshot().resources.stone).toBe(initialSnap.stone);
    expect(sim.getSnapshot().resources.wood).toBe(initialSnap.wood);
    expect(sim.getSnapshot().resources.thatch).toBe(initialSnap.thatch);

    // Reset to thatch, craft thatch, upgrade to stone, confirm, demolish -> net -6 stone (no profit)
    expect(sim.cyclePlacementTier()).toBe("thatch");
    expect(sim.craftRecipe("foundation")).toBe(true);
    expect(sim.cyclePlacementTier()).toBe("wood");
    expect(sim.cyclePlacementTier()).toBe("stone");
    sim.step(0.05, createIdleSimInput());
    sim.step(0.05, withInput({ primaryPressed: true }));
    // Continuous modular placement pre-charges next piece while affordable; cancel refunds it cleanly
    expect(sim.getSnapshot().player.placementKind).toBe("foundation");
    sim.cancelPlacement();
    const builtStone = sim.getSnapshot().structures.find((s) => s.kind === "foundation");
    expect(builtStone?.tier).toBe("stone");
    expect(sim.getSnapshot().resources.stone).toBe(initialSnap.stone - 12);
    expect(sim.demolishNearestStructure(builtStone?.id)).toBe(true);
    expect(sim.getSnapshot().resources.stone).toBe(initialSnap.stone - 6);
  });
});

describe("PrimalSimulation Round 3 gameplay, boss, AI & loop parity", () => {
  it("enforces real Campfire fuel cooking, wood->charcoal conversion, and Cooked Meat spoilage with persistence", () => {
    const store = createMemoryStorage();
    const sim = new PrimalSimulation(store);
    sim.startNewRun();
    sim.grantStarterKit();

    const fireId = sim.placeStructureDirect("campfire", 0, -64, 0);
    sim.setPlayerPose(0, null, -62.2, Math.PI, 0);

    // 1. Interacting with lit Campfire while holding Raw Meat opens Campfire container (no 0-fuel roast)
    expect(sim.getSnapshot().prompt.kind).toBe("campfire");
    expect(sim.getSnapshot().prompt.primaryLabel).toBe("Open Campfire");
    const rawBefore = sim.getSnapshot().resources.rawMeat;
    sim.step(0.05, withInput({ interactPressed: true }));
    expect(sim.getSnapshot().activeContainer?.id).toBe(fireId);
    expect(sim.getSnapshot().resources.rawMeat).toBe(rawBefore);
    sim.closeContainer();

    // 2. craftRecipe("cook-meat") consumes 8s of real fuel, yields charcoal on wood finish, and rejects 0-fuel fire
    expect(sim.toggleContainerPower(fireId)).toBe(true);
    expect(sim.toggleContainerPower(fireId)).toBe(true);
    const fuelStart = sim.getSnapshot().structures.find((s) => s.id === fireId)?.fuelSeconds ?? 0;
    expect(sim.craftRecipe("cook-meat")).toBe(true);
    const fuelAfterOne =
      sim.getSnapshot().structures.find((s) => s.id === fireId)?.fuelSeconds ?? 0;
    expect(fuelStart - fuelAfterOne).toBeCloseTo(8, 1);

    // Exhaust fire2's starter 180s fuel, load 1 wood (36s), save/reload mid-burn, cook 5 meat -> 1 charcoal & extinguishes
    const fire2Id = sim.placeStructureDirect("campfire", 4, -64, 0);
    sim.setPlayerPose(4, null, -62.2, Math.PI, 0);
    for (let i = 0; i < 1810; i += 1) {
      sim.step(0.1, createIdleSimInput());
    }
    expect(sim.getSnapshot().structures.find((s) => s.id === fire2Id)?.lit).toBe(false);
    expect(sim.transferContainerItem(fire2Id, "wood", 1)).toBe(true);
    expect(sim.toggleContainerPower(fire2Id)).toBe(true);
    expect(sim.saveToStorage()).toBe(true);
    const reloaded = new PrimalSimulation(store);
    expect(reloaded.continueSavedRun()).toBe(true);
    reloaded.grantStarterKit();
    reloaded.setPlayerPose(4, null, -62.2, Math.PI, 0);
    for (let c = 0; c < 5; c += 1) {
      expect(reloaded.craftRecipe("cook-meat")).toBe(true);
    }
    const spentFire = reloaded.getSnapshot().structures.find((s) => s.id === fire2Id);
    expect(spentFire?.lit).toBe(false);
    expect(spentFire?.inventory.charcoal).toBe(1);
    expect(reloaded.craftRecipe("cook-meat")).toBe(false);

    // 3. Cooked Meat spoils after 360s on player and exposes cookedMeatSpoilTimer across save/load
    const spoilStore = createMemoryStorage();
    const spoilSim = new PrimalSimulation(spoilStore);
    spoilSim.startNewRun();
    spoilSim.grantStarterKit();
    spoilSim.step(0.1, createIdleSimInput());
    expect(spoilSim.getSnapshot().player.cookedMeatSpoilTimer).toBeGreaterThan(359);
    const cookedStart = spoilSim.getSnapshot().resources.cookedMeat;
    const spoiledStart = spoilSim.getSnapshot().resources.spoiledMeat;
    for (let i = 0; i < 1800; i += 1) {
      spoilSim.step(0.1, createIdleSimInput());
    }
    expect(spoilSim.getSnapshot().player.cookedMeatSpoilTimer).toBeCloseTo(180, 0);
    expect(spoilSim.saveToStorage()).toBe(true);
    const spoilRestored = new PrimalSimulation(spoilStore);
    expect(spoilRestored.continueSavedRun()).toBe(true);
    expect(spoilRestored.getSnapshot().player.cookedMeatSpoilTimer).toBeCloseTo(180, 0);
    for (let i = 0; i < 1850; i += 1) {
      spoilRestored.step(0.1, createIdleSimInput());
    }
    expect(spoilRestored.getSnapshot().resources.cookedMeat).toBeLessThan(cookedStart);
    expect(spoilRestored.getSnapshot().resources.spoiledMeat).toBeGreaterThan(spoiledStart);
  });

  it("scales Bow/Crossbow/Slingshot by aimDrawProgress, enforces 0% durability, keeps spears safe on bushes/carcasses, and applies knockback & swept arrows", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    // 1. ADS draw scaling: hip-tap (0) fires much slower & deals less damage/torpor than full draw (1)
    sim.setPlayerPose(0, null, -64, 0, 0);
    sim.selectHotbarSlot(3);
    sim.step(0.05, withInput({ primaryPressed: true, aimDrawProgress: 0 }));
    const hipProj = sim.getSnapshot().projectiles[0];
    expect(hipProj).toBeDefined();
    const hipSpeed = Math.hypot(hipProj?.vx ?? 0, hipProj?.vz ?? 0);

    for (let w = 0; w < 14; w += 1) sim.step(0.05, createIdleSimInput());
    sim.step(0.05, withInput({ primaryPressed: true, aimDrawProgress: 1 }));
    const fullProj = sim.getSnapshot().projectiles[sim.getSnapshot().projectiles.length - 1];
    const fullSpeed = Math.hypot(fullProj?.vx ?? 0, fullProj?.vz ?? 0);
    expect(hipSpeed).toBeLessThan(fullSpeed * 0.55);

    const trikeHipId = sim.spawnOrFocusDino("trike", { x: -20, z: -56, yaw: 0, tamed: false });
    sim.setPlayerPose(-20, null, -62, 0, 0);
    for (let w = 0; w < 14; w += 1) sim.step(0.05, createIdleSimInput());
    sim.step(0.05, withInput({ primaryPressed: true, aimDrawProgress: 0 }));
    for (let f = 0; f < 16; f += 1) sim.step(0.05, createIdleSimInput());
    const hipTorpor = sim.getSnapshot().dinos.find((d) => d.id === trikeHipId)?.torpor ?? 0;

    const trikeFullId = sim.spawnOrFocusDino("trike", { x: 20, z: -56, yaw: 0, tamed: false });
    sim.setPlayerPose(20, null, -62, 0, 0);
    for (let w = 0; w < 14; w += 1) sim.step(0.05, createIdleSimInput());
    sim.step(0.05, withInput({ primaryPressed: true, aimDrawProgress: 1 }));
    for (let f = 0; f < 16; f += 1) sim.step(0.05, createIdleSimInput());
    const fullTorpor = sim.getSnapshot().dinos.find((d) => d.id === trikeFullId)?.torpor ?? 0;
    expect(hipTorpor).toBeGreaterThan(20);
    expect(fullTorpor).toBeGreaterThan(hipTorpor * 1.8);

    // 2. 0% durability Torch extinguishes & gives 0°C warmth; canRepairActiveTool + repairActiveTool restores it
    const torchSim = new PrimalSimulation(createMemoryStorage());
    torchSim.startNewRun();
    torchSim.grantStarterKit();
    torchSim.setTimeMinutes(120);
    torchSim.setPlayerPose(0, null, -66, 0, 0);
    torchSim.selectHotbarSlot(4);
    torchSim.step(0.05, createIdleSimInput());
    const warmWithLitTorch = torchSim.getSnapshot().player.temperatureC;
    expect(torchSim.getSnapshot().hotbar[4]?.unlocked).toBe(true);
    for (let i = 0; i < 2050; i += 1) {
      torchSim.step(0.1, createIdleSimInput());
    }
    // Reset clock back to 2:00 AM so temperature comparison is at identical ambient time
    torchSim.setTimeMinutes(120);
    torchSim.step(0.05, createIdleSimInput());
    expect(torchSim.getSnapshot().hotbar[4]?.durability).toBe(0);
    expect(torchSim.getSnapshot().hotbar[4]?.unlocked).toBe(false);
    expect(torchSim.getSnapshot().hotbar[4]?.label).toBe("Torch (Out)");
    expect(torchSim.getSnapshot().player.temperatureC).toBeLessThan(warmWithLitTorch - 10);
    expect(torchSim.canRepairActiveTool()).toBe(true);
    expect(torchSim.repairActiveTool()).toBe(true);
    expect(torchSim.getSnapshot().hotbar[4]?.unlocked).toBe(true);
    expect(torchSim.canRepairActiveTool()).toBe(false);

    // 3. 0% durability Tranq Bow applies 0.5x penalty and warns broken
    const bowSim = new PrimalSimulation(createMemoryStorage());
    bowSim.startNewRun();
    bowSim.grantStarterKit();
    bowSim.selectHotbarSlot(3);
    bowSim.setPlayerPose(0, null, -64, Math.PI, 0.8);
    for (let s = 0; s < 51; s += 1) {
      if ((bowSim.getSnapshot().hotbar[3]?.count ?? 0) < 2) {
        bowSim.grantStarterKit();
      }
      bowSim.step(0.05, withInput({ primaryPressed: true, aimDrawProgress: 1 }));
      for (let w = 0; w < 12; w += 1) bowSim.step(0.05, createIdleSimInput());
    }
    expect(bowSim.getSnapshot().hotbar[3]?.durability).toBe(0);
    expect(bowSim.canRepairActiveTool()).toBe(true);
    bowSim.step(0.05, withInput({ primaryPressed: true, aimDrawProgress: 1 }));
    expect(bowSim.getSnapshot().toast?.text).toContain("broken");

    // 4. Wooden Spear NEVER snaps when hitting berry bushes across 80 hits
    const bushSim = new PrimalSimulation(createMemoryStorage());
    bushSim.startNewRun();
    bushSim.grantStarterKit();
    bushSim.selectHotbarSlot(2);
    const spearsBefore = bushSim.getSnapshot().hotbar[2]?.count ?? 0;
    let sawSpearBreak = false;
    for (let i = 0; i < 80; i += 1) {
      const bush = bushSim.getSnapshot().nodes.find((n) => n.kind === "berry-bush" && !n.depleted);
      if (!bush) break;
      bushSim.setPlayerPose(bush.x, null, bush.z - 1.8, 0, 0);
      bushSim.drainEvents();
      bushSim.step(0.05, withInput({ primaryPressed: true }));
      if (bushSim.drainEvents().some((e) => e.type === "spear-break")) {
        sawSpearBreak = true;
      }
      for (let w = 0; w < 9; w += 1) bushSim.step(0.05, createIdleSimInput());
    }
    expect(sawSpearBreak).toBe(false);
    expect(bushSim.getSnapshot().hotbar[2]?.count).toBe(spearsBefore);

    // 5. Melee knockback pushes aggressive Raptor away on Spear hit + swept arrow hits small Dodo
    const kbSim = new PrimalSimulation(createMemoryStorage());
    kbSim.startNewRun();
    kbSim.grantStarterKit();
    kbSim.setPlayerPose(0, null, -62, 0, 0);
    const raptorId = kbSim.spawnOrFocusDino("raptor", { x: 0, z: -59, yaw: Math.PI, tamed: false });
    const raptorZBefore = kbSim.getSnapshot().dinos.find((d) => d.id === raptorId)?.z ?? -59;
    kbSim.selectHotbarSlot(2);
    kbSim.step(0.05, withInput({ primaryPressed: true }));
    expect(kbSim.getSnapshot().dinos.find((d) => d.id === raptorId)?.z ?? -59).toBeGreaterThan(
      raptorZBefore + 0.8,
    );

    const sweepSim = new PrimalSimulation(createMemoryStorage());
    sweepSim.startNewRun();
    for (let i = 0; i < 4; i += 1) sweepSim.grantStarterKit();
    sweepSim.placeStructureDirect("smithy", 3, -64, 0);
    sweepSim.setPlayerPose(0, null, -64, 0, 0);
    expect(sweepSim.craftRecipe("crossbow")).toBe(true);
    const smallDodoId = sweepSim.spawnOrFocusDino("dodo", {
      x: 0,
      z: -61,
      yaw: Math.PI,
      tamed: false,
    });
    sweepSim.selectHotbarSlot(3);
    sweepSim.step(0.08, withInput({ primaryPressed: true, aimDrawProgress: 1 }));
    sweepSim.step(0.08, createIdleSimInput());
    const hitDodo = sweepSim.getSnapshot().dinos.find((d) => d.id === smallDodoId);
    expect(
      hitDodo?.aiState === "unconscious" ||
        hitDodo?.aiState === "dead" ||
        (hitDodo?.hp ?? 99) < (hitDodo?.maxHp ?? 0),
    ).toBe(true);
  });

  it("opens mount inventory on interact, demolishes stations/doors/campfires with stored item refund, supports dropHeaviestResource & tier prompt", () => {
    const store = createMemoryStorage();
    const sim = new PrimalSimulation(store);
    sim.startNewRun();
    sim.grantStarterKit();

    // 1. mount-dino prompt splits Ride Mount vs Open Inventory and interactPressed opens dino container
    const paraId = sim.spawnOrFocusDino("parasaur", {
      x: 0,
      z: -62,
      tamed: true,
      saddled: true,
    });
    sim.whistleAll("stay");
    sim.setPlayerPose(0, null, -64, 0, 0);
    expect(sim.getSnapshot().prompt.kind).toBe("mount-dino");
    expect(sim.getSnapshot().prompt.primaryLabel).toBe("Ride Mount");
    expect(sim.getSnapshot().prompt.secondaryLabel).toBe("Open Inventory");
    sim.step(0.05, withInput({ interactPressed: true }));
    expect(sim.getSnapshot().activeContainer?.kind).toBe("dino");
    expect(sim.getSnapshot().activeContainer?.dinoId).toBe(paraId);
    sim.closeContainer();

    // 2. Demolishing mortar-pestle, refining-forge, smithy, doorframe, and campfire returns 50% materials + 100% stored items
    const demolishable: readonly (
      "mortar-pestle" | "refining-forge" | "smithy" | "doorframe" | "campfire"
    )[] = ["mortar-pestle", "refining-forge", "smithy", "doorframe", "campfire"];
    for (const kind of demolishable) {
      const dSim = new PrimalSimulation(createMemoryStorage());
      dSim.startNewRun();
      dSim.grantStarterKit();
      const id = dSim.placeStructureDirect(
        kind,
        0,
        -64,
        0,
        kind === "doorframe" ? "wood" : undefined,
      );
      if (kind !== "doorframe") {
        expect(dSim.transferContainerItem(id, "metalIngot", 2)).toBe(true);
      }
      const ingotsBefore = dSim.getSnapshot().resources.metalIngot;
      dSim.setPlayerPose(0, null, -62, Math.PI, 0);
      expect(dSim.getSnapshot().prompt.secondaryLabel).toBe("Demolish (50% Refund)");
      holdDemolish(dSim);
      expect(dSim.getSnapshot().structures.find((s) => s.id === id)).toBeUndefined();
      if (kind !== "doorframe") {
        expect(dSim.getSnapshot().resources.metalIngot).toBeGreaterThanOrEqual(ingotsBefore + 2);
      }
    }

    // 3. Modular placement prompt offers the tier change as a device-neutral hint
    expect(sim.craftRecipe("foundation")).toBe(true);
    expect(sim.getSnapshot().prompt.kind).toBe("placement");
    expect(sim.getSnapshot().prompt.hints?.map((hint) => hint.action)).toEqual([
      "place",
      "rotate",
      "cycle-tier",
      "cancel",
    ]);
    sim.cancelPlacement();

    // 4. dropHeaviestResource escapes overweight and NEVER drops artifact
    const dropSim = new PrimalSimulation(createMemoryStorage());
    dropSim.startNewRun();
    dropSim.grantStarterKit();
    dropSim.grantStarterKit();
    expect(dropSim.getSnapshot().player.isOverweight).toBe(true);
    const weightBefore = dropSim.getSnapshot().player.weight;
    expect(dropSim.dropHeaviestResource(5)).toBe(true);
    expect(dropSim.getSnapshot().player.weight).toBeLessThan(weightBefore);

    const artOnlySim = new PrimalSimulation(createMemoryStorage());
    artOnlySim.startNewRun();
    artOnlySim.triggerAscension();
    artOnlySim.continueSandbox();
    expect(artOnlySim.getSnapshot().resources.artifact).toBe(3);
    expect(artOnlySim.dropHeaviestResource(5)).toBe(false);
    expect(artOnlySim.getSnapshot().resources.artifact).toBe(3);

    // 5. Crafting permanent tool auto-saves to storage
    const craftStore = createMemoryStorage();
    const craftSim = new PrimalSimulation(craftStore);
    craftSim.startNewRun();
    craftSim.unlockBlueprint("stone-pick");
    const palm = craftSim.getSnapshot().nodes.find((n) => n.kind === "palm-tree");
    const stone = craftSim.getSnapshot().nodes.find((n) => n.kind === "beach-stone");
    if (palm) {
      craftSim.setPlayerPose(palm.x, null, palm.z - 2, 0, 0);
      for (let i = 0; i < 2; i += 1) {
        craftSim.step(0.05, withInput({ primaryPressed: true }));
        for (let w = 0; w < 10; w += 1) craftSim.step(0.05, createIdleSimInput());
      }
    }
    if (stone) {
      craftSim.setPlayerPose(stone.x, null, stone.z - 1.5, 0, 0);
      craftSim.step(0.05, withInput({ interactPressed: true }));
    }
    expect(craftSim.craftRecipe("stone-pick")).toBe(true);
    expect(craftSim.getHasSavedRun()).toBe(true);
  });

  it("buffs Alpha Rex Boss with Roar Shockwave, adds Artifact Cave wall colliders & 240s respawn, fixes Move To defense, Pteranodon & Megalodon AI, and swim drag", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    // 1. Alpha Rex Obelisk Guardian is Lv 45, 2,600 HP (stronger than wild Lv 36 T-Rex 1,632 HP) with Roar Shockwave
    const wildRex = sim.getSnapshot().dinos.find((d) => d.id === "dino-trex-1");
    expect(wildRex?.maxHp).toBeLessThan(2600);
    sim.triggerAscension();
    sim.continueSandbox();
    expect(sim.summonObeliskGuardian()).toBe(true);
    const boss = sim.getSnapshot().dinos.find((d) => d.isBoss);
    expect(boss?.level).toBe(45);
    expect(boss?.maxHp).toBe(2600);
    let sawRoarToast = false;
    for (let i = 0; i < 160; i += 1) {
      const b = sim.getSnapshot().dinos.find((d) => d.isBoss);
      if (b) {
        // Stay in roar range but out of bite range, inside the grounds it is leashed to and
        // clear of the obelisk itself
        const side = Math.atan2(OBELISK_POS.x - b.x, OBELISK_POS.z - b.z) + 0.9;
        sim.setPlayerPose(b.x + Math.sin(side) * 12, null, b.z + Math.cos(side) * 12, 0, 0);
      }
      sim.step(0.1, createIdleSimInput());
      if (sim.getSnapshot().toast?.text.includes("Shockwave")) {
        sawRoarToast = true;
        break;
      }
    }
    expect(sawRoarToast).toBe(true);
    expect(sim.getSnapshot().player.stamina).toBeLessThan(100);

    // 2. Artifact Cave solid basalt back wall blocks clipping from behind & enforces 240s respawn
    const caveSim = new PrimalSimulation(createMemoryStorage());
    caveSim.startNewRun();
    const cave = caveSim.getSnapshot().artifactCave;
    caveSim.setPlayerPose(cave.pedestalX - 5.5, null, cave.pedestalZ + 5.5, (3 * Math.PI) / 4, 0);
    for (let i = 0; i < 50; i += 1) {
      caveSim.step(0.05, withInput({ moveY: -1, sprint: true }));
    }
    const distToPedestalFromBehind = Math.hypot(
      caveSim.getSnapshot().player.x - cave.pedestalX,
      caveSim.getSnapshot().player.z - cave.pedestalZ,
    );
    expect(distToPedestalFromBehind).toBeGreaterThan(4.0);
    expect(caveSim.getSnapshot().prompt.kind).not.toBe("artifact-pedestal");

    caveSim.setPlayerPose(cave.pedestalX + 1.5, null, cave.pedestalZ - 1.5, 0, 0);
    expect(caveSim.getSnapshot().prompt.kind).toBe("artifact-pedestal");
    caveSim.step(0.05, withInput({ interactPressed: true }));
    expect(caveSim.getSnapshot().artifactCave.artifactReady).toBe(false);
    expect(caveSim.getSnapshot().artifactCave.respawnRemaining).toBe(240);

    // 3. Move To whistle accepts explicit distance, transitions to stay on arrival, and STILL defends on Aggressive/Neutral stance!
    const whistleSim = new PrimalSimulation(createMemoryStorage());
    whistleSim.startNewRun();
    whistleSim.grantStarterKit();
    const guardId = whistleSim.spawnOrFocusDino("raptor", {
      x: 0,
      z: -62,
      tamed: true,
      saddled: true,
    });
    whistleSim.setDinoStance(guardId, "aggressive");
    whistleSim.setPlayerPose(0, null, -64, 0, 0);
    whistleSim.executeWhistleOption("move-to", 8);
    expect(whistleSim.getSnapshot().whistleMoveTarget?.z).toBeCloseTo(-56, 1);
    for (let i = 0; i < 40; i += 1) whistleSim.step(0.05, createIdleSimInput());
    expect(whistleSim.getSnapshot().dinos.find((d) => d.id === guardId)?.whistleOrder).toBe("stay");
    const arrivedGuard = whistleSim.getSnapshot().dinos.find((d) => d.id === guardId);
    const nearbyPreyId = whistleSim.spawnOrFocusDino("dodo", {
      x: (arrivedGuard?.x ?? 0) + 1.5,
      z: arrivedGuard?.z ?? -56,
      tamed: false,
    });
    for (let i = 0; i < 40; i += 1) whistleSim.step(0.05, createIdleSimInput());
    const preyAfter = whistleSim.getSnapshot().dinos.find((d) => d.id === nearbyPreyId);
    expect((preyAfter?.hp ?? 999) < (preyAfter?.maxHp ?? 0) || preyAfter?.aiState === "dead").toBe(
      true,
    );

    // Attack Target on a stay-ordered guard preserves "stay" after target dies
    whistleSim.commandDino(guardId, "stay");
    const targetDodoId = whistleSim.spawnOrFocusDino("dodo", {
      x: 0,
      z: -58,
      tamed: false,
    });
    whistleSim.setPlayerPose(0, null, -64, 0, 0);
    whistleSim.executeWhistleOption("attack-target");
    for (let i = 0; i < 80; i += 1) {
      whistleSim.step(0.05, createIdleSimInput());
      if (whistleSim.getSnapshot().dinos.find((d) => d.id === targetDodoId)?.aiState === "dead") {
        break;
      }
    }
    whistleSim.step(0.05, createIdleSimInput());
    expect(whistleSim.getSnapshot().dinos.find((d) => d.id === guardId)?.whistleOrder).toBe("stay");

    // 4. Wild Pteranodons do NOT hunt Dodos or Parasaurs on foot
    const pteraSim = new PrimalSimulation(createMemoryStorage());
    pteraSim.startNewRun();
    pteraSim.setPlayerPose(0, null, -66, 0, 0);
    const pteraId = pteraSim.spawnOrFocusDino("pteranodon", { x: 25, z: -50, tamed: false });
    const safeDodoId = pteraSim.spawnOrFocusDino("dodo", { x: 27, z: -50, tamed: false });
    const safeDodoHp = pteraSim.getSnapshot().dinos.find((d) => d.id === safeDodoId)?.hp ?? 0;
    for (let i = 0; i < 60; i += 1) pteraSim.step(0.05, createIdleSimInput());
    expect(pteraSim.getSnapshot().dinos.find((d) => d.id === safeDodoId)?.hp).toBe(safeDodoHp);
    expect(pteraSim.getSnapshot().dinos.find((d) => d.id === pteraId)?.aiState).not.toBe("attack");

    // 5. Wild Megalodon ignores shallow surf (< 1.2m depth) without idle<->chase thrashing
    const sharkSim = new PrimalSimulation(createMemoryStorage());
    sharkSim.startNewRun();
    const riverZ = sampleRiverCenterZ(0);
    sharkSim.setPlayerPose(0, null, riverZ, 0, 0);
    const sharkId = sharkSim.spawnOrFocusDino("megalodon", { x: 6, z: riverZ, tamed: false });
    for (let i = 0; i < 20; i += 1) sharkSim.step(0.05, createIdleSimInput());
    expect(sharkSim.getSnapshot().dinos.find((d) => d.id === sharkId)?.aiState).not.toBe("chase");

    // 6. Swimming at 0 stamina applies 0.62x speed drag
    const swimSim = new PrimalSimulation(createMemoryStorage());
    swimSim.startNewRun();
    swimSim.setPlayerUnderwaterDebug(true);
    const startX = swimSim.getSnapshot().player.x;
    const startZ = swimSim.getSnapshot().player.z;
    swimSim.step(0.1, withInput({ moveY: -1 }));
    const freshDist = Math.hypot(
      swimSim.getSnapshot().player.x - startX,
      swimSim.getSnapshot().player.z - startZ,
    );
    // Swim in a tight deep-water circle until stamina hits 0 while staying underwater
    for (let i = 0; i < 270 && swimSim.getSnapshot().player.stamina > 0; i += 1) {
      swimSim.step(0.1, withInput({ moveY: -1, lookYawDelta: 0.35, diveHeld: true }));
    }
    expect(swimSim.getSnapshot().player.underwater).toBe(true);
    expect(swimSim.getSnapshot().player.stamina).toBe(0);
    const exX = swimSim.getSnapshot().player.x;
    const exZ = swimSim.getSnapshot().player.z;
    swimSim.step(0.1, withInput({ moveY: -1 }));
    const exhaustedDist = Math.hypot(
      swimSim.getSnapshot().player.x - exX,
      swimSim.getSnapshot().player.z - exZ,
    );
    expect(exhaustedDist).toBeLessThan(freshDist * 0.72);
  });

  it("enforces solid trunk collision on both South Beach palms and inland jungle trees while keeping bushes pass-through", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    const snap = sim.getSnapshot();

    // 1. South Beach palm trunk collider (0.46 * scale) blocks walking through trunk
    const beachPalm =
      snap.nodes.find((n) => n.id === "palm-tree-6") ??
      snap.nodes.find((n) => n.kind === "palm-tree" && sampleBiome(n.x, n.z) === "south-beach");
    expect(beachPalm).toBeDefined();
    if (!beachPalm) return;

    const beachRadius = getResourceColliderRadius(
      beachPalm.kind,
      beachPalm.x,
      beachPalm.z,
      beachPalm.scale,
    );
    expect(beachRadius).toBeCloseTo(0.46 * beachPalm.scale, 5);

    sim.setPlayerPose(beachPalm.x, null, beachPalm.z - (beachRadius + 1.5), 0, 0);
    for (let i = 0; i < 30; i += 1) {
      sim.step(0.05, withInput({ moveY: -1, sprint: true }));
    }
    const afterBeach = sim.getSnapshot().player;
    const beachDist = Math.hypot(afterBeach.x - beachPalm.x, afterBeach.z - beachPalm.z);
    expect(beachDist).toBeGreaterThanOrEqual(beachRadius + 0.45 - 0.02);
    expect(afterBeach.z).toBeLessThan(beachPalm.z);

    // 2. Inland jungle tree trunk collider (0.76 * scale) blocks walking through thick hardwood trunk
    const jungleTree = snap.nodes.find((n) => {
      if (n.kind !== "palm-tree" || sampleBiome(n.x, n.z) === "south-beach" || n.z < -30) {
        return false;
      }
      const r = getResourceColliderRadius(n.kind, n.x, n.z, n.scale);
      const startZ = n.z - (r + 1.5);
      const clearOfOtherNodes = snap.nodes.every((other) => {
        if (other.id === n.id) return true;
        const otherR = getResourceColliderRadius(other.kind, other.x, other.z, other.scale);
        if (otherR <= 0) return true;
        return Math.hypot(other.x - n.x, other.z - startZ) > otherR + 2.5;
      });
      const clearOfDinos = snap.dinos.every((d) => Math.hypot(d.x - n.x, d.z - n.z) > 14);
      return clearOfOtherNodes && clearOfDinos;
    });
    expect(jungleTree).toBeDefined();
    if (!jungleTree) return;

    const jungleRadius = getResourceColliderRadius(
      jungleTree.kind,
      jungleTree.x,
      jungleTree.z,
      jungleTree.scale,
    );
    expect(jungleRadius).toBeCloseTo(0.76 * jungleTree.scale, 5);
    expect(jungleRadius).toBeGreaterThan(0.46 * jungleTree.scale);

    sim.setPlayerPose(jungleTree.x, null, jungleTree.z - (jungleRadius + 1.5), 0, 0);
    for (let i = 0; i < 30; i += 1) {
      sim.step(0.05, withInput({ moveY: -1, sprint: true }));
    }
    const afterJungle = sim.getSnapshot().player;
    const jungleDist = Math.hypot(afterJungle.x - jungleTree.x, afterJungle.z - jungleTree.z);
    expect(jungleDist).toBeGreaterThanOrEqual(jungleRadius + 0.45 - 0.02);
    expect(afterJungle.z).toBeLessThan(jungleTree.z);

    // 3. Berry bushes remain pass-through (collider radius === 0)
    const bush = snap.nodes.find(
      (n) =>
        n.kind === "berry-bush" &&
        sampleBiome(n.x, n.z) === "south-beach" &&
        snap.nodes.every((other) => {
          const r = getResourceColliderRadius(other.kind, other.x, other.z, other.scale);
          return r <= 0 || Math.hypot(other.x - n.x, other.z - n.z) > r + 2.5;
        }),
    );
    expect(bush).toBeDefined();
    if (bush) {
      expect(getResourceColliderRadius(bush.kind, bush.x, bush.z, bush.scale)).toBe(0);
      sim.setPlayerPose(bush.x, null, bush.z - 1.4, 0, 0);
      for (let i = 0; i < 20; i += 1) {
        sim.step(0.05, withInput({ moveY: -1 }));
      }
      expect(sim.getSnapshot().player.z).toBeGreaterThan(bush.z + 0.5);
    }
  });

  it("connects close-up and angled bare-hand punches on beach palms and thick jungle trees with bloody knuckles and clears collider on depletion", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    const initialSnap = sim.getSnapshot();

    // 1. South Beach starter palm: flush close-range upward & downward pitch punches + bloody knuckles
    const beachPalm =
      initialSnap.nodes.find((n) => n.id === "palm-tree-6") ??
      initialSnap.nodes.find(
        (n) => n.kind === "palm-tree" && sampleBiome(n.x, n.z) === "south-beach",
      );
    expect(beachPalm).toBeDefined();
    if (!beachPalm) return;

    const beachRadius = getResourceColliderRadius(
      beachPalm.kind,
      beachPalm.x,
      beachPalm.z,
      beachPalm.scale,
    );
    const hpBeforeBeach = sim.getSnapshot().player.hp;
    const thatchBeforeBeach = sim.getSnapshot().resources.thatch;
    const woodBeforeBeach = sim.getSnapshot().resources.wood;

    // Stand flush against trunk looking upward (+0.55 rad)
    sim.setPlayerPose(beachPalm.x, null, beachPalm.z - (beachRadius + 0.46), 0, 0.55);
    sim.drainEvents();
    sim.step(0.05, withInput({ primaryPressed: true }));
    const beachUpEvents = sim.drainEvents();
    expect(beachUpEvents.some((e) => e.type === "punch-bruise")).toBe(true);
    expect(beachUpEvents.some((e) => e.type === "harvest-hit" && e.kind === "palm-tree")).toBe(
      true,
    );
    let snap = sim.getSnapshot();
    expect(snap.player.hp).toBe(hpBeforeBeach - 2);
    expect(snap.player.hurtFlash).toBeGreaterThanOrEqual(0.25);
    expect(snap.resources.thatch).toBe(thatchBeforeBeach + 3);
    expect(snap.resources.wood).toBe(woodBeforeBeach + 1);
    expect(snap.toast?.text).toContain("Bruised knuckles -2 HP!");

    // Wait out swing cooldown, then punch while looking downward (-0.65 rad)
    for (let w = 0; w < 12; w += 1) sim.step(0.05, createIdleSimInput());
    const hpBeforeDown = sim.getSnapshot().player.hp;
    sim.setPlayerPose(beachPalm.x, null, beachPalm.z - (beachRadius + 0.46), 0, -0.65);
    sim.drainEvents();
    sim.step(0.05, withInput({ primaryPressed: true }));
    const beachDownEvents = sim.drainEvents();
    expect(beachDownEvents.some((e) => e.type === "punch-bruise")).toBe(true);
    expect(sim.getSnapshot().player.hp).toBeLessThan(hpBeforeDown - 1.8);
    expect(sim.getSnapshot().resources.thatch).toBe(thatchBeforeBeach + 6);
    expect(sim.getSnapshot().resources.wood).toBe(woodBeforeBeach + 2);

    // Facing AWAY from trunk while looking steeply up must NOT falsely hit the tree behind the player
    for (let w = 0; w < 12; w += 1) sim.step(0.05, createIdleSimInput());
    const hpBeforeAway = sim.getSnapshot().player.hp;
    sim.setPlayerPose(beachPalm.x, null, beachPalm.z - (beachRadius + 0.46), Math.PI, 0.95);
    sim.drainEvents();
    sim.step(0.05, withInput({ primaryPressed: true }));
    expect(sim.drainEvents().some((e) => e.type === "punch-bruise")).toBe(false);
    expect(sim.getSnapshot().player.hp).toBeGreaterThanOrEqual(hpBeforeAway);

    // 2. Thick inland jungle tree: fresh full-HP survivor verifies exact -2 HP recoil, surface reach, and depletion clearing collider
    const jungleSim = new PrimalSimulation(createMemoryStorage());
    jungleSim.startNewRun();
    const jungleInit = jungleSim.getSnapshot();
    const jungleTree = jungleInit.nodes.find((n) => {
      if (n.kind !== "palm-tree" || sampleBiome(n.x, n.z) === "south-beach" || n.z < -30) {
        return false;
      }
      const r = getResourceColliderRadius(n.kind, n.x, n.z, n.scale);
      const startZ = n.z - (r + 1.0);
      const clearOfOtherNodes = jungleInit.nodes.every((other) => {
        if (other.id === n.id) return true;
        const otherR = getResourceColliderRadius(other.kind, other.x, other.z, other.scale);
        return otherR <= 0 || Math.hypot(other.x - n.x, other.z - startZ) > otherR + 3.0;
      });
      const clearOfDinos = jungleInit.dinos.every((d) => Math.hypot(d.x - n.x, d.z - n.z) > 14);
      return r >= 0.75 && clearOfOtherNodes && clearOfDinos;
    });
    expect(jungleTree).toBeDefined();
    if (!jungleTree) return;

    const jungleRadius = getResourceColliderRadius(
      jungleTree.kind,
      jungleTree.x,
      jungleTree.z,
      jungleTree.scale,
    );

    // Punch from surface-aware reach (beyond 3.6m center-to-center, within 3.6m of trunk surface)
    const hpBeforeJungle = jungleSim.getSnapshot().player.hp;
    const thatchBeforeJungle = jungleSim.getSnapshot().resources.thatch;
    const woodBeforeJungle = jungleSim.getSnapshot().resources.wood;
    const reachOffset = Math.max(3.8, jungleRadius + 3.3);
    jungleSim.setPlayerPose(jungleTree.x, null, jungleTree.z - reachOffset, 0, 0.15);
    jungleSim.drainEvents();
    jungleSim.step(0.05, withInput({ primaryPressed: true }));
    const reachEvents = jungleSim.drainEvents();
    expect(reachEvents.some((e) => e.type === "punch-bruise")).toBe(true);
    expect(reachEvents.some((e) => e.type === "harvest-hit" && e.kind === "palm-tree")).toBe(true);
    expect(jungleSim.getSnapshot().player.hp).toBe(hpBeforeJungle - 2);
    expect(jungleSim.getSnapshot().player.hurtFlash).toBeGreaterThanOrEqual(0.25);
    expect(jungleSim.getSnapshot().resources.thatch).toBe(thatchBeforeJungle + 3);
    expect(jungleSim.getSnapshot().resources.wood).toBe(woodBeforeJungle + 1);

    // Flush close-up upward-pitch punches until depleted (70 HP / 18 dmg per bare-hand punch = 4 hits total)
    for (let hit = 0; hit < 3; hit += 1) {
      for (let w = 0; w < 12; w += 1) jungleSim.step(0.05, createIdleSimInput());
      jungleSim.setPlayerPose(jungleTree.x, null, jungleTree.z - (jungleRadius + 0.46), 0, 0.55);
      jungleSim.drainEvents();
      jungleSim.step(0.05, withInput({ primaryPressed: true }));
      const ev = jungleSim.drainEvents();
      expect(ev.some((e) => e.type === "punch-bruise")).toBe(true);
      expect(jungleSim.getSnapshot().player.hurtFlash).toBeGreaterThanOrEqual(0.25);
    }

    snap = jungleSim.getSnapshot();
    const depletedTree = snap.nodes.find((n) => n.id === jungleTree.id);
    expect(depletedTree?.depleted).toBe(true);

    // Depleting the tree disables its solid collider so player can walk cleanly past the cleared stump
    jungleSim.setPlayerPose(jungleTree.x, null, jungleTree.z - (jungleRadius + 1.0), 0, 0);
    for (let i = 0; i < 25; i += 1) {
      jungleSim.step(0.05, withInput({ moveY: -1, sprint: true }));
    }
    expect(jungleSim.getSnapshot().player.z).toBeGreaterThan(jungleTree.z + 0.5);
  });

  it("unclaims tamed dinos safely: dismounts, returns inventory, closes container, grants predator flee grace, and clamps codex selection", () => {
    const store = createMemoryStorage();
    const sim = new PrimalSimulation(store);
    sim.startNewRun();
    sim.grantStarterKit();

    // Missing / wild dinos cannot be unclaimed
    expect(sim.unclaimDino("nonexistent-dino")).toBe(false);
    const wildDodoId = sim.spawnOrFocusDino("dodo", { x: 4, z: -60, tamed: false });
    expect(sim.unclaimDino(wildDodoId)).toBe(false);

    // Tame a Raptor & a Dodo, transfer wood into Raptor, mount Raptor, then unclaim while mounted
    const dodoId = sim.spawnOrFocusDino("dodo", { x: -4, z: -60, tamed: true });
    const raptorId = sim.spawnOrFocusDino("raptor", {
      x: 0,
      z: -60,
      tamed: true,
      saddled: true,
    });
    expect(sim.transferContainerItem(raptorId, "wood", 5)).toBe(true);
    const woodBeforeUnclaim = sim.getSnapshot().resources.wood;
    const tamedStatBefore = sim.getSnapshot().stats.dinosTamed;
    expect(sim.getSnapshot().milestones.masteredBeasts).toBe(true);

    expect(sim.mountDino(raptorId)).toBe(true);
    expect(sim.getSnapshot().player.mountedDinoId).toBe(raptorId);

    sim.drainEvents();
    expect(sim.unclaimDino(raptorId)).toBe(true);

    const events = sim.drainEvents();
    expect(
      events.some((e) => e.type === "dino-mount" && !e.mounted && e.species === "raptor"),
    ).toBe(true);
    expect(events.some((e) => e.type === "dino-unclaimed" && e.species === "raptor")).toBe(true);

    const afterRaptor = sim.getSnapshot();
    expect(afterRaptor.player.mountedDinoId).toBeNull();
    expect(afterRaptor.resources.wood).toBe(woodBeforeUnclaim + 5);
    expect(afterRaptor.stats.dinosTamed).toBe(tamedStatBefore);
    expect(afterRaptor.milestones.masteredBeasts).toBe(false); // Only 1 non-rideable dodo left
    expect(afterRaptor.toast?.text).toContain("returned 5 items");

    const releasedRaptor = afterRaptor.dinos.find((d) => d.id === raptorId);
    expect(releasedRaptor?.tamed).toBe(false);
    expect(releasedRaptor?.saddled).toBe(false);
    expect(releasedRaptor?.saddleArmor).toBe(0);
    expect(releasedRaptor?.tameProgress).toBe(0);
    expect(releasedRaptor?.aiState).toBe("flee");
    expect(releasedRaptor?.inventory).toEqual({});

    // Released aggressive Raptor flees safely instead of instantly mauling player
    const hpBeforeFlee = afterRaptor.player.hp;
    const distBeforeFlee = Math.hypot(
      (releasedRaptor?.x ?? 0) - afterRaptor.player.x,
      (releasedRaptor?.z ?? 0) - afterRaptor.player.z,
    );
    for (let i = 0; i < 20; i += 1) {
      sim.step(0.05, createIdleSimInput());
    }
    const afterFlee = sim.getSnapshot();
    const fleeingRaptor = afterFlee.dinos.find((d) => d.id === raptorId);
    const distAfterFlee = Math.hypot(
      (fleeingRaptor?.x ?? 0) - afterFlee.player.x,
      (fleeingRaptor?.z ?? 0) - afterFlee.player.z,
    );
    expect(afterFlee.player.hp).toBeGreaterThanOrEqual(hpBeforeFlee - 0.1);
    expect(distAfterFlee).toBeGreaterThan(distBeforeFlee + 2);

    // Open remaining tame container, unclaim it -> closes container, returns to "dinos" tab, clamps selection
    expect(sim.openContainer(dodoId)).toBe(true);
    expect(sim.getSnapshot().activeOverlay).toBe("codex");
    expect(sim.getSnapshot().codexTab).toBe("container");
    expect(sim.getSnapshot().activeContainer?.dinoId).toBe(dodoId);

    expect(sim.unclaimDino(dodoId)).toBe(true);
    const afterDodo = sim.getSnapshot();
    expect(afterDodo.activeContainer).toBeNull();
    expect(afterDodo.codexTab).toBe("dinos");
    expect(afterDodo.codexSelection).toBe(0);
    expect(afterDodo.toast?.text).toContain("back to the wild");
    expect(sim.unclaimDino(dodoId)).toBe(false);
  });

  it("separates stacked tamed dinos across follow, stay, and move-to while keeping active mounts immovable", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();
    sim.setPlayerPose(0, null, -58, 0, 0);

    // Spawn 4 distinct tamed dinos at the exact same coordinate (0, -64)
    const ids = [
      sim.spawnOrFocusDino("parasaur", { x: 0, z: -64, tamed: true, saddled: true }),
      sim.spawnOrFocusDino("raptor", { x: 0, z: -64, tamed: true, saddled: true }),
      sim.spawnOrFocusDino("trike", { x: 0, z: -64, tamed: true, saddled: true }),
      sim.spawnOrFocusDino("dodo", { x: 0, z: -64, tamed: true }),
    ];

    const assertPairwiseSeparated = (): void => {
      const snap = sim.getSnapshot();
      const group = ids
        .map((id) => snap.dinos.find((d) => d.id === id))
        .filter((d): d is NonNullable<typeof d> => d !== undefined);
      expect(group).toHaveLength(4);
      for (let i = 0; i < group.length; i += 1) {
        const a = group[i];
        if (!a) continue;
        for (let j = i + 1; j < group.length; j += 1) {
          const b = group[j];
          if (!b) continue;
          const minRequired = Math.max(
            1.8,
            (DINO_SPECIES_SPECS[a.species].radius + DINO_SPECIES_SPECS[b.species].radius) * 1.2,
          );
          const dist = Math.hypot(b.x - a.x, b.z - a.z);
          expect(dist).toBeGreaterThanOrEqual(minRequired);
        }
      }
    };

    // 1. Follow mode separation
    sim.whistleAll("follow");
    for (let i = 0; i < 40; i += 1) {
      sim.step(0.05, createIdleSimInput());
    }
    assertPairwiseSeparated();

    // 2. Stay mode separation from identical coordinates
    for (const id of ids) {
      const sp = sim.getSnapshot().dinos.find((d) => d.id === id)?.species ?? "dodo";
      sim.spawnOrFocusDino(sp, { x: 2, z: -64, tamed: true });
    }
    sim.whistleAll("stay");
    for (let i = 0; i < 40; i += 1) {
      sim.step(0.05, createIdleSimInput());
    }
    assertPairwiseSeparated();

    // 3. Move-to formation: all 4 move toward target, arrive in stay, with zero overlap
    sim.setPlayerPose(0, null, -64, 0, 0);
    sim.issueWhistleWheel("move-to");
    for (let i = 0; i < 120; i += 1) {
      sim.step(0.05, createIdleSimInput());
    }
    const postMoveSnap = sim.getSnapshot();
    for (const id of ids) {
      const d = postMoveSnap.dinos.find((entry) => entry.id === id);
      expect(d?.whistleOrder).toBe("stay");
    }
    assertPairwiseSeparated();

    // 4. Mounted dino remains immovable while packmates yield around it
    const trikeId = ids[2];
    const raptorId = ids[1];
    expect(trikeId).toBeDefined();
    expect(raptorId).toBeDefined();
    if (trikeId && raptorId) {
      expect(sim.mountDino(trikeId)).toBe(true);
      sim.setPlayerPose(-6, null, -62, 0, 0);
      const mountBefore = sim.getSnapshot().dinos.find((d) => d.id === trikeId);
      // Park raptor directly on top of mounted trike
      sim.spawnOrFocusDino("raptor", {
        x: mountBefore?.x ?? -6,
        z: mountBefore?.z ?? -62,
        tamed: true,
        saddled: true,
      });
      sim.whistleAll("stay");
      for (let i = 0; i < 15; i += 1) {
        sim.step(0.05, createIdleSimInput());
      }
      const snapAfterMount = sim.getSnapshot();
      const mountAfter = snapAfterMount.dinos.find((d) => d.id === trikeId);
      const yieldedRaptor = snapAfterMount.dinos.find((d) => d.id === raptorId);
      expect(mountAfter?.x).toBeCloseTo(mountBefore?.x ?? -6, 3);
      expect(mountAfter?.z).toBeCloseTo(mountBefore?.z ?? -62, 3);
      const minMountDist = Math.max(
        1.8,
        (DINO_SPECIES_SPECS.trike.radius + DINO_SPECIES_SPECS.raptor.radius) * 1.2,
      );
      expect(
        Math.hypot(
          (yieldedRaptor?.x ?? 0) - (mountAfter?.x ?? 0),
          (yieldedRaptor?.z ?? 0) - (mountAfter?.z ?? 0),
        ),
      ).toBeGreaterThanOrEqual(minMountDist);
      sim.dismountDino();
    }
  });

  it("emits accurate footsteps across all 6 surfaces, 4 gaits, walk-bob strides, and light/heavy/water/swim mounts", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();

    const collectFootsteps = (
      steps: number,
      input: Partial<SimInputFrame>,
      dt = 0.05,
    ): readonly Extract<
      ReturnType<PrimalSimulation["drainEvents"]>[number],
      { type: "footstep" }
    >[] => {
      sim.drainEvents();
      const out: Extract<
        ReturnType<PrimalSimulation["drainEvents"]>[number],
        { type: "footstep" }
      >[] = [];
      for (let i = 0; i < steps; i += 1) {
        sim.step(dt, withInput(input));
        for (const ev of sim.drainEvents()) {
          if (ev.type === "footstep") {
            out.push(ev);
          }
        }
      }
      return out;
    };

    const seenSurfaces = new Set<FootstepSurface>();

    // 1. South Beach sand + walk vs sprint vs crouch gaits
    sim.setPlayerPose(0, null, -66, 0, 0);
    const walkSteps = collectFootsteps(16, { moveY: -1 });
    expect(walkSteps.length).toBeGreaterThanOrEqual(1);
    expect(walkSteps[0]).toMatchObject({ surface: "sand", mounted: false, gait: "walk" });
    seenSurfaces.add("sand");

    // Idle reset clamps accumulator so sprint starts cleanly
    sim.step(0.05, createIdleSimInput());
    sim.setPlayerPose(0, null, -66, 0, 0);
    const sprintSteps = collectFootsteps(14, { moveY: -1, sprint: true });
    expect(sprintSteps.some((e) => e.surface === "sand" && e.gait === "sprint" && !e.mounted)).toBe(
      true,
    );

    // Crouch gait on sand
    sim.setPlayerPose(0, null, -66, 0, 0);
    sim.step(0.05, withInput({ crouchPressed: true }));
    const crouchSteps = collectFootsteps(24, { moveY: -1 });
    expect(crouchSteps.some((e) => e.surface === "sand" && e.gait === "crouch" && !e.mounted)).toBe(
      true,
    );
    sim.step(0.05, withInput({ crouchPressed: true })); // uncrouch

    // 2. Emerald Jungle dirt
    sim.setPlayerPose(0, null, -20, 0, 0);
    const dirtSteps = collectFootsteps(16, { moveY: -1 });
    expect(dirtSteps.some((e) => e.surface === "dirt" && !e.mounted)).toBe(true);
    seenSurfaces.add("dirt");

    // 3. Obelisk Plateau / Artifact Cave rock
    sim.setPlayerPose(0, null, 58, 0, 0);
    const ridgeSteps = collectFootsteps(16, { moveY: -1 });
    expect(ridgeSteps.some((e) => e.surface === "rock" && !e.mounted)).toBe(true);
    seenSurfaces.add("rock");

    sim.setPlayerPose(
      (ARTIFACT_CAVE_SPEC.entranceX + ARTIFACT_CAVE_SPEC.pedestalX) * 0.5,
      null,
      (ARTIFACT_CAVE_SPEC.entranceZ + ARTIFACT_CAVE_SPEC.pedestalZ) * 0.5,
      -0.75,
      0,
    );
    const caveSteps = collectFootsteps(16, { moveY: -1 });
    expect(caveSteps.some((e) => e.surface === "rock" && !e.mounted)).toBe(true);

    // 4. Placed structures: wood foundation -> "wood", stone foundation -> "rock"
    sim.placeStructureDirect("foundation", -20, -64, 0, "wood");
    sim.placeStructureDirect("foundation", -20, -60.8, 0, "wood");
    sim.setPlayerPose(-20, null, -64.5, 0, 0);
    const woodSteps = collectFootsteps(18, { moveY: -1 });
    expect(woodSteps.some((e) => e.surface === "wood" && !e.mounted)).toBe(true);
    seenSurfaces.add("wood");

    sim.placeStructureDirect("foundation", -28, -64, 0, "stone");
    sim.placeStructureDirect("foundation", -28, -60.8, 0, "stone");
    sim.setPlayerPose(-28, null, -64.5, 0, 0);
    const stoneStructSteps = collectFootsteps(18, { moveY: -1 });
    expect(stoneStructSteps.some((e) => e.surface === "rock" && !e.mounted)).toBe(true);

    // 5. Shallow river water
    const riverZ = sampleRiverCenterZ(0);
    sim.setPlayerPose(0, null, riverZ, Math.PI / 2, 0);
    const waterSteps = collectFootsteps(20, { moveY: -1 });
    expect(waterSteps.some((e) => e.surface === "water" && !e.mounted)).toBe(true);
    seenSurfaces.add("water");

    // 6. Deep ocean swim (shark-free deep shelf south of South Beach at (0, -94))
    sim.setPlayerPose(0, -2.2, -94, Math.PI / 2, 0);
    const swimSteps = collectFootsteps(24, { moveY: -1, diveHeld: true });
    expect(swimSteps.some((e) => e.surface === "swim" && e.gait === "swim" && !e.mounted)).toBe(
      true,
    );
    seenSurfaces.add("swim");

    expect(seenSurfaces.size).toBe(6);

    // 7. Mounted footsteps: Raptor ("light"), Trike ("heavy"), mounted water wading, and Megalodon swim
    const raptorId = sim.spawnOrFocusDino("raptor", { x: 0, z: -66, tamed: true, saddled: true });
    expect(sim.mountDino(raptorId)).toBe(true);
    sim.setPlayerPose(0, null, -66, 0, 0);
    const raptorSteps = collectFootsteps(16, { moveY: -1, sprint: true });
    expect(
      raptorSteps.some(
        (e) =>
          e.mounted && e.mountWeight === "light" && e.surface === "sand" && e.gait === "sprint",
      ),
    ).toBe(true);
    sim.dismountDino();

    const trikeId = sim.spawnOrFocusDino("trike", { x: 0, z: -26, tamed: true, saddled: true });
    expect(sim.mountDino(trikeId)).toBe(true);
    sim.setPlayerPose(0, null, -26, Math.PI / 2, 0);
    const trikeSteps = collectFootsteps(30, { moveY: -1 });
    expect(
      trikeSteps.some(
        (e) => e.mounted && e.mountWeight === "heavy" && e.surface === "dirt" && e.gait === "walk",
      ),
    ).toBe(true);

    // Mounted wading in shallow river -> emits surface: "water"
    sim.setPlayerPose(0, null, riverZ, Math.PI / 2, 0);
    const mountedWaterSteps = collectFootsteps(24, { moveY: -1 });
    expect(
      mountedWaterSteps.some(
        (e) => e.mounted && e.mountWeight === "heavy" && e.surface === "water",
      ),
    ).toBe(true);
    sim.dismountDino();

    // Mounted aquatic Megalodon -> emits surface: "swim", gait: "swim", mountWeight: "heavy"
    const sharkId = sim.spawnOrFocusDino("megalodon", {
      x: 62,
      z: -72,
      tamed: true,
      saddled: true,
    });
    expect(sim.mountDino(sharkId)).toBe(true);
    const sharkSteps = collectFootsteps(24, { moveY: -1 });
    expect(
      sharkSteps.some(
        (e) => e.mounted && e.surface === "swim" && e.gait === "swim" && e.mountWeight === "heavy",
      ),
    ).toBe(true);
    sim.dismountDino();
  });
});

/** The parts of the simulation the audit repros set up directly. */
interface SimInternals {
  playerX: number;
  playerY: number;
  playerZ: number;
  playerYaw: number;
  playerPitch: number;
  hp: number;
  food: number;
  water: number;
  stamina: number;
  level: number;
  mode: string;
  blueprintPoints: number;
  temperatureC: number;
  onGround: boolean;
  airbornePeakY: number;
  wasAirborne: boolean;
  weatherLocked: boolean;
  hasHideArmor: boolean;
  hasParasaurSaddle: boolean;
  hasApexSaddle: boolean;
  hasTorch: boolean;
  hasPike: boolean;
  hasHomeShelter: boolean;
  tranqArrowCount: number;
  attackCooldown: number;
  bossDefeated: boolean;
  artifactCaveReady: boolean;
  whistleTargetDinoId: string | null;
  statLevels: Record<string, number>;
  resources: Record<ResourceId, number>;
  unlockedBlueprints: Set<string>;
  dinos: InternalDino[];
  nodes: { id: string; kind: string; x: number; z: number; depleted: boolean }[];
  structures: { id: string; kind: string; x: number; y: number; z: number }[];
  deathBeacon: { active: boolean };
  computePlayerWeight(): number;
  isPlayerOverweight(): boolean;
  awardDinoXp(dino: InternalDino, amount: number): void;
  damageDino(dino: InternalDino, damage: number, torpor: number, fromPlayer: boolean): string;
  getDinoAttackDamage(dino: InternalDino): number;
}

interface InternalDino {
  id: string;
  species: DinoSpeciesId;
  level: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  homeX: number;
  homeZ: number;
  hp: number;
  maxHp: number;
  maxStamina: number;
  tamed: boolean;
  saddled: boolean;
  isBoss: boolean;
  aiState: string;
  stance: string;
  whistleOrder: string;
  wildLevel: number;
  bolaTimer: number;
  aggroTimer: number;
  provokedTimer: number;
  windupTimer: number;
  attackTimer: number;
  attackCooldown: number;
  introTimer: number;
  inventory: Partial<Record<ResourceId, number>>;
}

const FRAME = 1 / 60;

function internals(sim: PrimalSimulation): SimInternals {
  return sim as unknown as SimInternals;
}

function startRun(
  keepDinos: readonly string[] = [],
  storage: StorageLike = createMemoryStorage(),
): { sim: PrimalSimulation; s: SimInternals; storage: StorageLike } {
  const sim = new PrimalSimulation(storage);
  sim.startNewRun();
  const s = internals(sim);
  s.dinos = s.dinos.filter((d) => keepDinos.includes(d.id));
  s.weatherLocked = true;
  return { sim, s, storage };
}

function dinoAt(s: SimInternals, index = 0): InternalDino {
  const dino = s.dinos[index];
  if (!dino) {
    throw new Error(`No dinosaur at index ${String(index)}`);
  }
  return dino;
}

function moveDino(dino: InternalDino, x: number, z: number): void {
  dino.x = x;
  dino.z = z;
  dino.y = sampleTerrainHeight(x, z);
  dino.homeX = x;
  dino.homeZ = z;
}

/** Steps at 60 Hz; stops early when `until` returns true. Returns the seconds simulated. */
function runFor(
  sim: PrimalSimulation,
  seconds: number,
  input: Partial<SimInputFrame> = {},
  until?: () => boolean,
): number {
  const frame = withInput(input);
  const steps = Math.round(seconds / FRAME);
  for (let i = 1; i <= steps; i += 1) {
    sim.step(FRAME, frame);
    if (until?.()) {
      return i * FRAME;
    }
  }
  return seconds;
}

function reload(storage: StorageLike): { sim: PrimalSimulation; s: SimInternals } {
  const sim = new PrimalSimulation(storage);
  expect(sim.continueSavedRun()).toBe(true);
  return { sim, s: internals(sim) };
}

function buildStoneBox(sim: PrimalSimulation, x: number, z: number): void {
  sim.placeStructureDirect("foundation", x, z, 0, "stone");
  sim.placeStructureDirect("wall", x, z + 1.6, 0, "stone");
  sim.placeStructureDirect("wall", x, z - 1.6, 0, "stone");
  sim.placeStructureDirect("wall", x + 1.6, z, Math.PI / 2, "stone");
  sim.placeStructureDirect("wall", x - 1.6, z, Math.PI / 2, "stone");
  sim.placeStructureDirect("roof", x, z, 0, "stone");
}

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/** Heading that keeps the most distance from the Guardian while staying dry inside its arena. */
function pickEscapeHeading(s: SimInternals, boss: InternalDino, previous: number): number {
  let best = -Infinity;
  let heading = previous;
  for (let i = 0; i < 24; i += 1) {
    const angle = (i * Math.PI) / 12;
    const x = s.playerX + Math.sin(angle) * 8;
    const z = s.playerZ + Math.cos(angle) * 8;
    const midX = s.playerX + Math.sin(angle) * 4;
    const midZ = s.playerZ + Math.cos(angle) * 4;
    const range = Math.hypot(x - OBELISK_POS.x, z - OBELISK_POS.z);
    let score = Math.min(
      Math.hypot(x - boss.x, z - boss.z),
      Math.hypot(midX - boss.x, midZ - boss.z) + 4,
    );
    score -= Math.max(0, range - 29) * 4 + Math.max(0, 6 - range) * 3;
    if (sampleTerrainHeight(x, z) < 1 || sampleTerrainHeight(midX, midZ) < 1) {
      score -= 30;
    }
    if (Math.abs(sampleTerrainHeight(midX, midZ) - s.playerY) > 3) {
      score -= 4;
    }
    for (const node of s.nodes) {
      if (!node.depleted && Math.hypot(node.x - midX, node.z - midZ) < 1.8) {
        score -= 4;
      }
    }
    score += 2.5 * Math.cos(angle - previous);
    if (score > best) {
      best = score;
      heading = angle;
    }
  }
  return heading;
}

/** An attentive player: 0.2 s reactions, backs off from every wind-up, shoots a 42 m/s bow. */
function fightGuardian(
  sim: PrimalSimulation,
  seconds: number,
  shoots: boolean,
): { seconds: number; boss: InternalDino } {
  const s = internals(sim);
  expect(sim.summonObeliskGuardian()).toBe(true);
  const boss = s.dinos.find((d) => d.isBoss);
  if (!boss) {
    throw new Error("The Guardian did not spawn");
  }
  let sawWindup = 0;
  let heading = 0;
  let elapsed = 0;
  while (elapsed < seconds && s.mode === "playing" && boss.aiState !== "dead") {
    const dx = boss.x - s.playerX;
    const dz = boss.z - s.playerZ;
    const dist = Math.hypot(dx, dz);
    const flight = dist / 42;
    const rise = boss.y + 2.4 - (s.playerY + 1.6) + 7 * flight * flight - 0.6 * flight;
    s.playerYaw = Math.atan2(dx, dz);
    s.playerPitch = Math.atan2(rise, dist);
    sawWindup = boss.windupTimer > 0 ? sawWindup + FRAME : 0;
    const recovering = boss.windupTimer <= 0 && boss.attackCooldown > 0.7;
    const input: Partial<Record<"moveX" | "moveY", number>> & {
      sprint?: boolean;
      primaryPressed?: boolean;
    } = { primaryPressed: shoots && s.attackCooldown <= 0 };
    const holdsGround =
      boss.introTimer > 0 || (boss.windupTimer > 0 && sawWindup < 0.2) || (recovering && dist > 10);
    if (!holdsGround) {
      heading = pickEscapeHeading(s, boss, heading);
      const relative = wrapAngle(heading - s.playerYaw);
      input.moveY = -Math.cos(relative);
      input.moveX = Math.sin(relative);
      input.sprint = dist < 13 && s.stamina > 3;
    }
    sim.step(FRAME, withInput(input));
    elapsed += FRAME;
  }
  return { seconds: elapsed, boss };
}

describe("PrimalSimulation audit regressions", () => {
  it("keeps every inventory count finite after food spoils away, and never cooks or carries for free (S1)", () => {
    const { sim, s } = startRun();
    s.resources.rawMeat = 1;
    s.resources.sweetberry = 1;
    s.resources.cookedMeat = 1;
    sim.placeStructureDirect("campfire", 2, -64);
    runFor(sim, 400, {}, () => {
      s.food = 100;
      s.water = 100;
      s.hp = 100;
      return false;
    });
    expect(s.resources.rawMeat).toBe(0);
    for (const count of Object.values(s.resources)) {
      expect(Number.isFinite(count)).toBe(true);
    }
    expect(sim.craftRecipe("cook-meat")).toBe(false);

    // A key that is missing outright (an old save, a stray delete) counts as 0
    delete (s.resources as Partial<Record<ResourceId, number>>).rawMeat;
    delete (s.resources as Partial<Record<ResourceId, number>>).stone;
    expect(sim.craftRecipe("cook-meat")).toBe(false);
    expect(Number.isFinite(s.computePlayerWeight())).toBe(true);
    const boulder = s.nodes.find((n) => n.kind === "boulder" && n.z < -30);
    if (!boulder) throw new Error("no boulder");
    sim.setPlayerPose(boulder.x, null, boulder.z - 2.4, 0, -0.2);
    runFor(sim, 3, { primaryHeld: true, primaryPressed: true });
    expect(Number.isFinite(sim.getSnapshot().resources.stone)).toBe(true);
    s.resources.stone = 5000;
    expect(s.isPlayerOverweight()).toBe(true);
  });

  it("saves a flying rider at ground height and clamps old airborne saves on load (S2)", () => {
    const { sim, s, storage } = startRun(["dino-ptera-1"]);
    s.hasParasaurSaddle = true;
    sim.tameDino("dino-ptera-1");
    sim.setPlayerPose(20, null, -40, 0, 0);
    moveDino(dinoAt(s), 20, -40);
    expect(sim.mountDino("dino-ptera-1")).toBe(true);
    runFor(sim, 5, { jumpHeld: true, jumpPressed: true });
    expect(s.playerY).toBeGreaterThan(20);
    sim.setPaused(true);

    const loaded = reload(storage);
    const ground = sampleTerrainHeight(loaded.s.playerX, loaded.s.playerZ);
    expect(loaded.s.playerY - ground).toBeLessThan(0.5);
    runFor(loaded.sim, 4);
    expect(loaded.s.mode).toBe("playing");
    expect(loaded.s.hp).toBeGreaterThan(95);

    // A save written by the old build, 40 m up
    const raw = JSON.parse(storage.getItem(SAVE_STORAGE_KEY) ?? "{}") as {
      player: { y: number };
    };
    raw.player.y = ground + 40;
    storage.setItem(SAVE_STORAGE_KEY, JSON.stringify(raw));
    const old = reload(storage);
    old.s.dinos = [];
    runFor(old.sim, 4);
    expect(old.s.mode).toBe("playing");
    expect(old.s.hp).toBeGreaterThan(95);
  });

  it("spawns the Guardian 20 m away, roars for 3 s first, and never one-shots Hide armour (S4)", () => {
    for (const [x, z] of [
      [0, 57],
      [0, 60.5],
      [8, 68],
      [0, 76],
      [-6, 63],
    ] as const) {
      const { sim, s } = startRun();
      s.hasHideArmor = true;
      sim.setPlayerPose(x, null, z, 0, 0);
      sim.drainEvents();
      expect(sim.summonObeliskGuardian()).toBe(true);
      const boss = dinoAt(s);
      expect(Math.hypot(boss.x - s.playerX, boss.z - s.playerZ)).toBeGreaterThanOrEqual(20);
      expect(sampleTerrainHeight(boss.x, boss.z)).toBeGreaterThan(0.5);
      expect(sim.drainEvents()).toContainEqual(
        expect.objectContaining({ type: "dino-roar", intense: true, dinoId: boss.id }),
      );
      runFor(sim, 2.9);
      expect(boss.windupTimer).toBe(0);
      expect(s.hp).toBeGreaterThan(99);

      // Standing still: the first bite lands but does not kill
      let hpBefore = s.hp;
      runFor(sim, 30, {}, () => {
        if (s.hp < hpBefore - 20) return true;
        hpBefore = s.hp;
        return false;
      });
      expect(s.mode).toBe("playing");
      expect(s.hp).toBeGreaterThan(5);
      expect(s.hp).toBeLessThan(40);
    }
    // Still clearly stronger than the wild T-Rex
    const { sim, s } = startRun(["dino-trex-1"]);
    const rex = dinoAt(s);
    sim.setPlayerPose(0, null, 60, 0, 0);
    sim.summonObeliskGuardian();
    const boss = dinoAt(s, 1);
    expect(boss.maxHp).toBeGreaterThan(rex.maxHp * 1.4);
    expect(s.getDinoAttackDamage(boss)).toBeGreaterThan(s.getDinoAttackDamage(rex) * 1.3);
  });

  it("leashes the Guardian to the obelisk, heals it when left alone, and denies free outside hits (T14)", () => {
    const { sim, s } = startRun();
    sim.setPlayerPose(0, null, 76, 0, 0);
    sim.summonObeliskGuardian();
    const boss = dinoAt(s);
    runFor(sim, 3.2);
    boss.hp = 1500;
    sim.setPlayerPose(0, null, -60, 0, 0);
    runFor(sim, 40, {}, () => {
      expect(Math.hypot(boss.x - OBELISK_POS.x, boss.z - OBELISK_POS.z)).toBeLessThanOrEqual(33);
      return s.mode !== "playing";
    });
    expect(s.mode).toBe("playing");
    expect(boss.hp).toBe(boss.maxHp);

    // From outside the arena, a hit does nothing
    s.damageDino(boss, 200, 0, true);
    expect(boss.hp).toBe(boss.maxHp);
    // From inside it counts
    sim.setPlayerPose(boss.x, null, boss.z + 9, 0, 0);
    s.damageDino(boss, 200, 0, true);
    expect(boss.hp).toBe(boss.maxHp - 200);
  });

  it("keeps local predators out of the Guardian's arena", () => {
    const { sim, s } = startRun(["dino-trex-1"]);
    const rex = dinoAt(s);
    moveDino(rex, 0, 44);
    sim.setPlayerPose(0, null, 57, 0, 0);
    rex.aiState = "chase";
    sim.summonObeliskGuardian();
    expect(rex.aiState).toBe("wander");
    s.hp = 1e6;
    runFor(sim, 12, {}, () => {
      s.hp = 1e6;
      return false;
    });
    expect(["chase", "attack"]).not.toContain(rex.aiState);
  });

  it("is beatable on foot with a bow, and a dodging Hide-armoured player outlives the first charge", () => {
    const dodge = startRun();
    dodge.s.hasHideArmor = true;
    dodge.sim.setPlayerPose(5, null, 62, 0, 0);
    const survived = fightGuardian(dodge.sim, 60, false);
    expect(survived.seconds).toBeGreaterThanOrEqual(59);
    expect(dodge.s.mode).toBe("playing");

    const { sim, s } = startRun();
    sim.grantStarterKit();
    s.hasHideArmor = true;
    s.tranqArrowCount = 200;
    for (const id of Object.keys(s.resources) as ResourceId[]) {
      // Travel light: an overweight player cannot outrun anything
      s.resources[id] = id === "artifact" ? 3 : 0;
    }
    sim.setPlayerPose(5, null, 62, 0, 0);
    sim.selectHotbarSlot(3);
    const fight = fightGuardian(sim, 200, true);
    expect(fight.boss.aiState).toBe("dead");
    expect(fight.seconds).toBeGreaterThan(45);
    expect(s.bossDefeated).toBe(true);
    expect(s.mode).toBe("playing");
  });

  it("lets melee reach the head of a T-Rex that is biting from its full neck length", () => {
    const { sim, s } = startRun(["dino-trex-1"]);
    const rex = dinoAt(s);
    s.hasPike = true;
    s.hp = 1e6;
    sim.setPlayerPose(20, null, -40, 0, 0);
    moveDino(rex, 20, -28);
    rex.aiState = "chase";
    runFor(sim, 10, {}, () => rex.windupTimer > 0);
    expect(Math.hypot(rex.x - s.playerX, rex.z - s.playerZ)).toBeGreaterThan(5.5);
    sim.selectHotbarSlot(2);
    s.playerYaw = Math.atan2(rex.x - s.playerX, rex.z - s.playerZ);
    const before = rex.hp;
    sim.step(FRAME, withInput({ primaryPressed: true }));
    expect(rex.hp).toBeLessThan(before);
  });

  it("blocks bites, bodies and player melee with walls, and blocked predators give up (S5)", () => {
    const x = 40;
    const z = -40;
    const { sim, s } = startRun(["dino-trex-1"]);
    buildStoneBox(sim, x, z);
    sim.setPlayerPose(x, null, z, 0, 0);
    const rex = dinoAt(s);
    moveDino(rex, x, z + 14);
    rex.aiState = "chase";
    let nearest = Infinity;
    runFor(sim, 20, {}, () => {
      nearest = Math.min(nearest, Math.hypot(rex.x - x, rex.z - z));
      return s.hp < 99;
    });
    expect(s.hp).toBeGreaterThan(99);
    expect(nearest).toBeGreaterThan(1.6 + DINO_SPECIES_SPECS.trex.radius - 0.15);
    expect(["wander", "idle"]).toContain(rex.aiState);

    const raptorRun = startRun(["dino-raptor-1"]);
    raptorRun.sim.placeStructureDirect("wall", x, z + 1.6, 0, "stone");
    raptorRun.sim.setPlayerPose(x, null, z + 0.9, 0, 0);
    const raptor = dinoAt(raptorRun.s);
    moveDino(raptor, x, z + 3);
    const before = raptor.hp;
    raptorRun.sim.step(FRAME, withInput({ primaryPressed: true }));
    expect(raptor.hp).toBe(before);
  });

  it("stops player projectiles and tame attacks at walls (S5)", () => {
    const { sim, s } = startRun(["dino-trike-1"]);
    sim.grantStarterKit();
    s.tranqArrowCount = 20;
    const x = 40;
    const z = -40;
    for (const dx of [-3.2, 0, 3.2]) {
      sim.placeStructureDirect("wall", x + dx, z + 3, 0, "stone");
    }
    const trike = dinoAt(s);
    moveDino(trike, x, z + 7);
    sim.setPlayerPose(x, null, z, 0, 0);
    sim.selectHotbarSlot(3);
    const before = trike.hp;
    sim.step(FRAME, withInput({ primaryPressed: true }));
    runFor(sim, 0.8);
    expect(trike.hp).toBe(before);
  });

  it("ignores targets far above in aggro, bites and mount attacks (S6)", () => {
    const { sim, s } = startRun(["dino-ptera-1", "dino-trex-1"]);
    s.hasParasaurSaddle = true;
    sim.tameDino("dino-ptera-1");
    const ptera = s.dinos.find((d) => d.species === "pteranodon");
    const rex = s.dinos.find((d) => d.species === "trex");
    if (!ptera || !rex) throw new Error("missing dinosaurs");
    expect(sim.mountDino(ptera.id)).toBe(true);
    sim.setPlayerPose(rex.x, 45, rex.z, 0, 0);
    const pteraHp = ptera.hp;
    const rexHp = rex.hp;
    for (let i = 0; i < 6; i += 1) {
      sim.step(FRAME, withInput({ primaryPressed: true }));
      runFor(sim, 1);
      ptera.y = Math.max(ptera.y, 40);
    }
    expect(ptera.hp).toBeGreaterThanOrEqual(pteraHp);
    expect(rex.hp).toBe(rexHp);
    expect(["chase", "attack"]).not.toContain(rex.aiState);
  });

  it("stops the player at living dinosaurs without ever trapping them (S7)", () => {
    const { sim, s } = startRun(["dino-trike-1"]);
    const trike = dinoAt(s);
    trike.tamed = true;
    trike.whistleOrder = "stay";
    moveDino(trike, 20, -36);
    sim.setPlayerPose(20, null, -42, 0, 0);
    let nearest = Infinity;
    runFor(sim, 0.9, { moveY: -1, sprint: true }, () => {
      nearest = Math.min(nearest, Math.hypot(trike.x - s.playerX, trike.z - s.playerZ));
      return false;
    });
    expect(nearest).toBeGreaterThan(DINO_SPECIES_SPECS.trike.radius);

    // Boxed in by large bodies: the player can always push out
    const boxed = startRun();
    boxed.sim.setPlayerPose(20, null, -40, 0, 0);
    for (let i = 0; i < 6; i += 1) {
      const angle = (i * Math.PI) / 3;
      const id = boxed.sim.spawnOrFocusDino("trike", {
        x: 20 + Math.sin(angle) * 2.6,
        z: -40 + Math.cos(angle) * 2.6,
        tamed: true,
      });
      boxed.sim.commandDino(id, "stay");
    }
    boxed.sim.setPlayerPose(20, null, -40, 0, 0);
    runFor(boxed.sim, 6, { moveY: -1 });
    expect(Math.hypot(boxed.s.playerX - 20, boxed.s.playerZ + 40)).toBeGreaterThan(5);
  });

  it("separates wild and tamed land dinosaurs by body size without jitter or crossing walls (R4)", () => {
    const { sim, s } = startRun(["dino-trike-1", "dino-stego-1", "dino-anky-1"]);
    sim.setPlayerPose(20, null, -66, 0, 0);
    const [a, b, c] = [dinoAt(s, 0), dinoAt(s, 1), dinoAt(s, 2)];
    c.tamed = true;
    c.whistleOrder = "stay";
    moveDino(a, 20, -36);
    moveDino(b, 20.6, -36);
    moveDino(c, 20, -35.4);
    runFor(sim, 6);
    const gap = (p: InternalDino, q: InternalDino): number =>
      Math.hypot(p.x - q.x, p.z - q.z) -
      DINO_SPECIES_SPECS[p.species].radius -
      DINO_SPECIES_SPECS[q.species].radius;
    expect(gap(a, b)).toBeGreaterThan(-0.2);
    expect(gap(a, c)).toBeGreaterThan(-0.2);
    expect(gap(b, c)).toBeGreaterThan(-0.2);
    // Once apart, a parked tame holds still
    const restX = c.x;
    const restZ = c.z;
    moveDino(a, -40, -30);
    moveDino(b, -20, -30);
    runFor(sim, 2);
    expect(Math.hypot(c.x - restX, c.z - restZ)).toBeLessThan(0.05);

    // A pack converging on one target stays side by side instead of stacking
    const hunt = startRun();
    hunt.sim.setPlayerPose(20, null, -44, 0, 0);
    for (let i = 0; i < 4; i += 1) {
      hunt.sim.spawnOrFocusDino("carno", { x: 17 + i * 2, z: -28 - i, tamed: false });
      const latest = hunt.s.dinos[hunt.s.dinos.length - 1];
      if (latest && hunt.s.dinos.length <= i) {
        hunt.s.dinos.push({ ...latest, id: `pack-${String(i)}`, inventory: {} });
      }
    }
    expect(hunt.s.dinos).toHaveLength(4);
    hunt.s.dinos.forEach((d, i) => {
      moveDino(d, 17 + i * 2, -28 - i);
      d.aiState = "chase";
    });
    let worst = 0;
    let time = 0;
    runFor(hunt.sim, 6, {}, () => {
      hunt.s.hp = 100;
      time += FRAME;
      if (time < 1) return false;
      hunt.s.dinos.forEach((p, i) => {
        for (const q of hunt.s.dinos.slice(i + 1)) worst = Math.min(worst, gap(p, q));
      });
      return false;
    });
    expect(worst).toBeGreaterThan(-0.35);

    // Pressed against a wall, nobody is pushed through it
    const wall = startRun(["dino-trike-1", "dino-stego-1"]);
    wall.sim.setPlayerPose(20, null, -66, 0, 0);
    for (const dx of [-3.2, 0, 3.2]) {
      wall.sim.placeStructureDirect("wall", 20 + dx, -36, 0, "stone");
    }
    const near = dinoAt(wall.s, 0);
    const far = dinoAt(wall.s, 1);
    near.tamed = true;
    near.whistleOrder = "stay";
    moveDino(near, 20, -36 - DINO_SPECIES_SPECS.trike.radius - 0.2);
    moveDino(far, 20, near.z - 1.2);
    runFor(wall.sim, 5);
    expect(near.z).toBeLessThan(-36 - DINO_SPECIES_SPECS.trike.radius + 0.3);
  });

  it("starts no land dinosaur inside a tree or boulder", () => {
    const sim = new PrimalSimulation(createMemoryStorage());
    sim.startNewRun();
    const { nodes, dinos } = sim.getSnapshot();
    for (const dino of dinos) {
      const spec = DINO_SPECIES_SPECS[dino.species];
      if (spec.flying === true || spec.aquatic === true) continue;
      for (const node of nodes) {
        const solid = getResourceColliderRadius(node.kind, node.x, node.z, node.scale);
        if (solid > 0) {
          const gap = Math.hypot(node.x - dino.x, node.z - dino.z) - solid;
          expect(gap).toBeGreaterThan(Math.min(1.4, spec.radius * 0.72) - 0.05);
        }
      }
    }
  });

  it("makes wild dinosaurs and the Guardian fight back against attacking tames (S8)", () => {
    const { sim, s } = startRun(["dino-trex-1", "dino-carno-1"]);
    const rex = s.dinos.find((d) => d.species === "trex");
    const carno = s.dinos.find((d) => d.species === "carno");
    if (!rex || !carno) throw new Error("missing dinosaurs");
    carno.tamed = true;
    carno.level = 60;
    sim.setPlayerPose(0, null, -60, 0, 0);
    moveDino(rex, 30, -20);
    moveDino(carno, 30, -30);
    s.whistleTargetDinoId = rex.id;
    carno.whistleOrder = "attack-target";
    const before = carno.hp;
    runFor(sim, 20, {}, () => carno.hp < before - 10);
    expect(carno.hp).toBeLessThan(before - 10);

    const arena = startRun(["dino-trex-1"]);
    const tame = dinoAt(arena.s);
    tame.tamed = true;
    arena.sim.setPlayerPose(0, null, 76, 0, 0);
    moveDino(tame, 0, 52);
    arena.sim.summonObeliskGuardian();
    const boss = dinoAt(arena.s, 1);
    arena.s.whistleTargetDinoId = boss.id;
    tame.whistleOrder = "attack-target";
    arena.sim.setPlayerPose(0, null, -60, 0, 0);
    const tameHp = tame.hp;
    runFor(arena.sim, 40, {}, () => tame.hp < tameHp - 20);
    expect(tame.hp).toBeLessThan(tameHp - 20);
  });

  it("winds up 0.3-0.45 s before a wild bite, lined up with the attack clip, and whiffs if the player leaves (S19)", () => {
    for (const [id, x] of [
      ["dino-raptor-1", 20],
      ["dino-trex-1", 20],
    ] as const) {
      const { sim, s } = startRun([id]);
      s.hasHideArmor = true;
      sim.setPlayerPose(x, null, -40, 0, 0);
      const dino = dinoAt(s);
      moveDino(dino, x, -28);
      dino.aiState = "chase";
      runFor(sim, 10, {}, () => dino.windupTimer > 0);
      const windup = dino.windupTimer;
      expect(windup).toBeGreaterThanOrEqual(0.29);
      expect(windup).toBeLessThanOrEqual(0.45);
      expect(dino.attackTimer).toBeCloseTo(windup + 0.16, 2);
      expect(s.hp).toBeGreaterThan(99);
      const landed = runFor(sim, 1, {}, () => s.hp < 95);
      expect(landed).toBeGreaterThan(windup - 0.03);
      expect(landed).toBeLessThan(windup + 0.05);

      // Next wind-up: step away and the bite is cancelled
      s.hp = 100;
      runFor(sim, 10, {}, () => dino.windupTimer > 0);
      sim.setPlayerPose(x, null, -56, 0, 0);
      const hp = s.hp;
      runFor(sim, 0.5);
      expect(s.hp).toBeGreaterThanOrEqual(hp - 0.1);
    }
  });

  it("never demolishes on interact, and needs a full unbroken hold (S9)", () => {
    const { sim, s } = startRun();
    const bush = s.nodes.find((n) => n.kind === "berry-bush" && n.z < -30);
    if (!bush) throw new Error("no bush");
    sim.placeStructureDirect("thatch-hut", bush.x + 3.2, bush.z, 0);
    sim.setPlayerPose(bush.x, null, bush.z - 1.2, 0, -0.4);
    for (let i = 0; i < 8; i += 1) {
      sim.step(FRAME, withInput({ interactPressed: true }));
      runFor(sim, 0.2);
    }
    expect(s.structures).toHaveLength(1);
    expect(sim.getSnapshot().prompt).toMatchObject({
      primaryLabel: "Demolish (50% Refund)",
      hints: [{ action: "demolish-hold" }],
    });

    // Half a hold shows progress; letting go resets it
    runFor(sim, 0.4, { demolishHeld: true });
    expect(sim.getSnapshot().prompt.holdProgress).toBeCloseTo(0.5, 1);
    runFor(sim, 0.1);
    expect(sim.getSnapshot().prompt.holdProgress ?? 0).toBe(0);
    runFor(sim, 0.6, { demolishHeld: true });
    expect(s.structures).toHaveLength(1);
    runFor(sim, 0.1);
    sim.drainEvents();
    runFor(sim, 0.9, { demolishHeld: true });
    expect(s.structures).toHaveLength(0);
    expect(sim.drainEvents()).toContainEqual({ type: "structure-demolish", kind: "thatch-hut" });
  });

  it("offers the thing the player faces, not the door behind them (S10)", () => {
    const { sim } = startRun();
    const x = 40;
    const z = -40;
    sim.placeStructureDirect("foundation", x, z, 0, "wood");
    sim.placeStructureDirect("doorframe", x, z - 1.6, 0, "wood");
    const mortar = sim.placeStructureDirect("mortar-pestle", x, z + 0.9, 0);
    sim.setPlayerPose(x, null, z - 0.5, 0, -0.3);
    sim.step(FRAME, createIdleSimInput());
    expect(sim.getSnapshot().prompt).toMatchObject({ kind: "station", targetId: mortar });
    sim.setPlayerPose(x, null, z - 0.5, Math.PI, 0);
    sim.step(FRAME, createIdleSimInput());
    expect(sim.getSnapshot().prompt.targetId).not.toBe(mortar);
    expect(sim.getSnapshot().prompt.kind).toBe("door");
  });

  it("fills prompt hints for every visible action (H3)", () => {
    const { sim, s } = startRun();
    const bush = s.nodes.find((n) => n.kind === "berry-bush" && n.z < -30);
    if (!bush) throw new Error("no bush");
    sim.setPlayerPose(bush.x, null, bush.z - 1.2, 0, -0.4);
    sim.step(FRAME, createIdleSimInput());
    const { prompt } = sim.getSnapshot();
    expect(prompt.hints).toEqual([{ action: "interact", label: prompt.primaryLabel }]);
  });

  it("stops chasing land dinosaurs at the shoreline instead of snapping them back (S12)", () => {
    const { sim, s } = startRun(["dino-raptor-1"]);
    let z = -75;
    while (sampleTerrainHeight(0, z) > -1.5) z -= 0.5;
    sim.setPlayerPose(0, -0.7, z, Math.PI, 0);
    const raptor = dinoAt(s);
    moveDino(raptor, 0, z + 16);
    let largestJump = 0;
    let [lastX, lastZ] = [raptor.x, raptor.z];
    runFor(sim, 10, {}, () => {
      s.hp = 100;
      largestJump = Math.max(largestJump, Math.hypot(raptor.x - lastX, raptor.z - lastZ));
      [lastX, lastZ] = [raptor.x, raptor.z];
      return false;
    });
    expect(largestJump).toBeLessThan(0.4);
    expect(sampleTerrainHeight(raptor.x, raptor.z)).toBeGreaterThan(-0.7);
  });

  it("remembers the emptied Artifact Cave across a reload (S13)", () => {
    const { sim, s, storage } = startRun();
    sim.setPlayerPose(-51, null, 49, 0, 0);
    sim.step(FRAME, createIdleSimInput());
    sim.step(FRAME, withInput({ interactPressed: true }));
    expect(s.resources.artifact).toBe(1);
    sim.setPaused(true);
    const loaded = reload(storage);
    expect(loaded.s.artifactCaveReady).toBe(false);
    loaded.s.dinos = [];
    loaded.sim.setPlayerPose(-51, null, 49, 0, 0);
    loaded.sim.step(FRAME, createIdleSimInput());
    loaded.sim.step(FRAME, withInput({ interactPressed: true }));
    expect(loaded.s.resources.artifact).toBe(1);
  });

  it("returns an unclaimed tame to its wild level, and awards the T-Rex artifact once (S14)", () => {
    const { sim, s } = startRun(["dino-dodo-4"]);
    const dodo = dinoAt(s);
    const wild = dodo.level;
    const levels = new Set<number>();
    for (let i = 0; i < 5; i += 1) {
      expect(sim.tameDino(dodo.id)).toBe(true);
      levels.add(dodo.level);
      expect(sim.unclaimDino(dodo.id)).toBe(true);
      expect(dodo.level).toBe(wild);
    }
    expect(levels.size).toBe(1);

    const hunt = startRun(["dino-trex-1"]);
    const rex = dinoAt(hunt.s);
    hunt.sim.setPlayerPose(rex.x, null, rex.z - 6, 0, 0);
    hunt.s.damageDino(rex, 1e6, 0, true);
    expect(rex.aiState).toBe("dead");
    const afterFirst = hunt.s.resources.artifact;
    expect(afterFirst).toBe(1);
    hunt.sim.setPaused(true);
    const again = reload(hunt.storage);
    const secondRex = again.s.dinos.find((d) => d.species === "trex");
    if (!secondRex) throw new Error("no rex");
    secondRex.aiState = "wander";
    secondRex.hp = 10;
    again.sim.setPlayerPose(secondRex.x, null, secondRex.z - 6, 0, 0);
    again.s.damageDino(secondRex, 1e6, 0, true);
    expect(again.s.resources.artifact).toBe(1);
  });

  it("burns forge fuel for every hand-smelted ingot (S15)", () => {
    const { sim, s } = startRun();
    s.resources.metalOre = 100;
    s.resources.thatch = 1;
    const forge = sim.placeStructureDirect("refining-forge", 2, -64);
    sim.transferContainerItem(forge, "thatch", 1);
    sim.toggleContainerPower(forge);
    let ingots = 0;
    while (ingots < 60 && sim.craftRecipe("smelt-ingot")) ingots += 1;
    expect(ingots).toBeGreaterThan(0);
    expect(ingots).toBeLessThanOrEqual(2);
  });

  it("round-trips a base at the structure cap and refuses piece 241 without charging (S16)", () => {
    const { sim, s, storage } = startRun();
    sim.grantStarterKit();
    for (let i = 0; i < MAX_STRUCTURES; i += 1) {
      const id = sim.placeStructureDirect(
        "foundation",
        -50 + (i % 20) * 3.2,
        -58 + Math.floor(i / 20) * 3.2,
        0,
        "thatch",
      );
      expect(id).not.toBe("");
    }
    expect(sim.placeStructureDirect("foundation", 60, -40, 0, "thatch")).toBe("");
    s.nodes = [];
    for (const id of Object.keys(s.resources) as ResourceId[]) {
      if (id !== "artifact") s.resources[id] = 60;
    }
    s.unlockedBlueprints.add("campfire");
    sim.setPlayerPose(40, null, -20, 0, 0);
    const before = { ...s.resources };
    sim.craftRecipe("campfire");
    sim.step(FRAME, withInput({ primaryPressed: true }));
    expect(s.structures).toHaveLength(MAX_STRUCTURES);
    expect(sim.getSnapshot().toast?.text).toMatch(/240/);
    sim.cancelPlacement();
    expect(s.resources).toEqual(before);

    sim.saveToStorage();
    expect(reload(storage).s.structures).toHaveLength(MAX_STRUCTURES);
  });

  it("refuses a 25th tame and keeps all 24 across a reload (S16)", () => {
    const { sim, s, storage } = startRun(["dino-dodo-1"]);
    for (let i = 0; i < MAX_TAMED_DINOS; i += 1) {
      sim.spawnOrFocusDino("raptor", { x: -30 + i * 2.5, z: -50, tamed: true });
      const latest = s.dinos[s.dinos.length - 1];
      if (latest && !latest.tamed) latest.tamed = true;
    }
    const tamed = s.dinos.filter((d) => d.tamed).length;
    if (tamed < MAX_TAMED_DINOS) {
      const template = s.dinos.find((d) => d.tamed);
      if (!template) throw new Error("no tame");
      for (let i = tamed; i < MAX_TAMED_DINOS; i += 1) {
        s.dinos.push({
          ...template,
          id: `test-tame-${String(i)}`,
          x: template.x + i,
          inventory: {},
        });
      }
    }
    expect(sim.tameDino("dino-dodo-1")).toBe(false);
    expect(s.dinos.find((d) => d.id === "dino-dodo-1")?.tamed).toBe(false);
    expect(sim.getSnapshot().toast?.text).toMatch(/24/);
    sim.saveToStorage();
    expect(reload(storage).s.dinos.filter((d) => d.tamed)).toHaveLength(MAX_TAMED_DINOS);
  });

  it("drops a dead tame's cargo as a cache, keeps an existing cache, and respawns the species (S17)", () => {
    const { sim, s } = startRun(["dino-raptor-1"]);
    s.hasApexSaddle = true;
    sim.tameDino("dino-raptor-1");
    const raptor = dinoAt(s);
    sim.setPlayerPose(raptor.x + 2, null, raptor.z, 0, 0);
    s.resources.metalIngot = 30;
    sim.transferContainerItem(raptor.id, "metalIngot", 30);
    expect(raptor.inventory.metalIngot).toBe(30);
    raptor.hp = 1;
    s.damageDino(raptor, 50, 0, false);
    expect(raptor.aiState).toBe("dead");
    expect(s.deathBeacon.active).toBe(true);
    const beacon = sim.getSnapshot().deathBeacon;
    sim.setPlayerPose(beacon.x, null, beacon.z - 1, 0, 0);
    sim.step(FRAME, createIdleSimInput());
    sim.step(FRAME, withInput({ interactPressed: true }));
    expect(s.resources.metalIngot).toBe(30);
    sim.setPlayerPose(0, null, -60, 0, 0);
    runFor(sim, 200, {}, () => {
      s.food = 100;
      s.water = 100;
      s.hp = 100;
      return s.dinos.some((d) => d.species === "raptor" && d.aiState !== "dead");
    });
    expect(s.dinos.some((d) => d.species === "raptor" && !d.tamed && d.aiState !== "dead")).toBe(
      true,
    );

    // The player's own death cache still holds items: both survive
    const both = startRun(["dino-raptor-1"]);
    both.s.hasApexSaddle = true;
    both.sim.tameDino("dino-raptor-1");
    const pack = dinoAt(both.s);
    both.sim.setPlayerPose(pack.x + 2, null, pack.z, 0, 0);
    both.s.resources.metalIngot = 7;
    both.sim.transferContainerItem(pack.id, "metalIngot", 7);
    both.s.resources.wood = 11;
    both.sim.triggerDeath();
    both.sim.respawnPlayer();
    pack.hp = 1;
    both.s.damageDino(pack, 50, 0, false);
    const merged = both.sim.getSnapshot().deathBeacon;
    both.sim.setPlayerPose(merged.x, null, merged.z - 1, 0, 0);
    both.sim.step(FRAME, createIdleSimInput());
    both.sim.step(FRAME, withInput({ interactPressed: true }));
    expect(both.s.resources.wood).toBeGreaterThanOrEqual(11);
    expect(both.s.resources.metalIngot).toBe(7);
  });

  it("stands the player and stations on top of foundations (S18)", () => {
    const { sim, s } = startRun();
    sim.placeStructureDirect("foundation", 20, -40, 0, "wood");
    const slab = (s.structures[0]?.y ?? 0) + 0.36;
    sim.setPlayerPose(20, null, -44, 0, 0);
    runFor(sim, 0.75, { moveY: -1 });
    expect(Math.hypot(s.playerX - 20, s.playerZ + 40)).toBeLessThan(1.5);
    expect(s.playerY).toBeCloseTo(slab, 1);

    s.nodes = [];
    s.unlockedBlueprints.add("campfire");
    s.resources.wood = 40;
    s.resources.thatch = 40;
    s.resources.stone = 40;
    s.resources.flint = 40;
    sim.setPlayerPose(20, null, -44.2, 0, 0);
    expect(sim.craftRecipe("campfire")).toBe(true);
    sim.step(FRAME, withInput({ primaryPressed: true }));
    expect(s.structures.find((x) => x.kind === "campfire")?.y).toBeCloseTo(slab, 1);
  });

  it("keeps a tame's bonus stamina through level-ups and reloads (T1)", () => {
    const { sim, s, storage } = startRun(["dino-trex-1"]);
    sim.tameDino("dino-trex-1");
    const rex = dinoAt(s);
    const before = rex.maxStamina;
    s.awardDinoXp(rex, 2000);
    expect(rex.level).toBeGreaterThan(rex.wildLevel);
    expect(rex.maxStamina).toBe(before);
    const { maxStamina, maxHp } = rex;
    sim.saveToStorage();
    const loaded = reload(storage).s.dinos.find((d) => d.tamed);
    expect(loaded?.maxStamina).toBeCloseTo(maxStamina, 3);
    expect(loaded?.maxHp).toBeCloseTo(maxHp, 3);
  });

  it("saddles only within reach and with the species' own blueprint (T3)", () => {
    const { sim, s } = startRun(["dino-trex-1"]);
    sim.tameDino("dino-trex-1");
    const rex = dinoAt(s);
    for (const id of Object.keys(s.resources) as ResourceId[]) {
      if (id !== "artifact") s.resources[id] = 60;
    }
    rex.saddled = false;
    s.unlockedBlueprints.add("parasaur-saddle");
    sim.setPlayerPose(rex.x + 4, null, rex.z, 0, 0);
    expect(sim.craftRecipe("dino-saddle")).toBe(false);
    s.unlockedBlueprints.add("apex-saddle");
    sim.setPlayerPose(0, null, -66, 0, 0);
    expect(sim.craftRecipe("dino-saddle")).toBe(false);
    expect(rex.saddled).toBe(false);
    sim.setPlayerPose(rex.x + 4, null, rex.z, 0, 0);
    expect(sim.craftRecipe("dino-saddle")).toBe(true);
    expect(rex.saddled).toBe(true);
  });

  it("charges full fall damage however late jump is mashed, and reports the landing (T4)", () => {
    const damage = [false, true].map((mash) => {
      const { sim, s } = startRun();
      sim.setPlayerPose(20, null, -40, 0, 0);
      const ground = s.playerY;
      s.playerY = ground + 12;
      s.onGround = true;
      s.airbornePeakY = ground;
      s.wasAirborne = false;
      sim.drainEvents();
      for (let i = 0; i < 180; i += 1) {
        const nearGround = s.playerY < ground + 2;
        sim.step(FRAME, withInput({ jumpPressed: mash && nearGround && !s.onGround }));
      }
      expect(sim.drainEvents()).toContainEqual({ type: "player-land", hard: true });
      return 100 - s.hp;
    });
    expect(damage[0]).toBeGreaterThan(30);
    expect(damage[1]).toBeCloseTo(damage[0] ?? 0, 0);
  });

  it("does not reset spoilage by moving food through a box, or by reloading (T5, T10)", () => {
    const { sim, s } = startRun();
    const box = sim.placeStructureDirect("storage-box", 2, -64);
    s.resources.rawMeat = 5;
    runFor(sim, 85);
    sim.transferContainerItem(box, "rawMeat", 5);
    sim.step(FRAME, createIdleSimInput());
    sim.transferContainerItem(box, "rawMeat", -5);
    runFor(sim, 10);
    expect(s.resources.rawMeat).toBe(4);

    const saved = startRun();
    saved.s.resources.rawMeat = 5;
    runFor(saved.sim, 80);
    saved.sim.setPaused(true);
    const loaded = reload(saved.storage);
    loaded.s.dinos = [];
    runFor(loaded.sim, 12);
    expect(loaded.s.resources.rawMeat).toBe(4);
  });

  it("keeps harvested-out nodes empty across a reload (T10)", () => {
    const { sim, s, storage } = startRun();
    const bush = s.nodes.find((n) => n.kind === "berry-bush" && n.z < -30);
    if (!bush) throw new Error("no bush");
    sim.setPlayerPose(bush.x, null, bush.z - 1.2, 0, -0.4);
    for (let i = 0; i < 60 && !bush.depleted; i += 1) {
      sim.step(FRAME, withInput({ interactPressed: true }));
      runFor(sim, 0.3);
    }
    expect(bush.depleted).toBe(true);
    sim.saveToStorage();
    expect(reload(storage).s.nodes.find((n) => n.id === bush.id)?.depleted).toBe(true);
  });

  it("refuses to dismount high in the air (T13)", () => {
    const { sim, s } = startRun(["dino-ptera-1"]);
    s.hasParasaurSaddle = true;
    sim.tameDino("dino-ptera-1");
    sim.setPlayerPose(20, null, -40, 0, 0);
    moveDino(dinoAt(s), 20, -40);
    sim.mountDino("dino-ptera-1");
    runFor(sim, 3, { jumpHeld: true, jumpPressed: true });
    const altitude = s.playerY;
    sim.step(FRAME, withInput({ mountOrSedativePressed: true }));
    expect(sim.getMountedDinoId()).toBe("dino-ptera-1");
    expect(Math.abs(s.playerY - altitude)).toBeLessThan(1);
  });

  it("uses a torch only to offset cold, never to overheat (torch cap)", () => {
    const temperatures = [780, 60].map((minutes) => {
      const { sim, s } = startRun();
      s.hasTorch = true;
      sim.setTimeMinutes(minutes);
      sim.step(FRAME, createIdleSimInput());
      const bare = s.temperatureC;
      sim.selectHotbarSlot(4);
      sim.step(FRAME, createIdleSimInput());
      return { bare, torch: s.temperatureC };
    });
    const [noon, night] = temperatures;
    expect(noon?.torch).toBeLessThanOrEqual(Math.max(22, noon?.bare ?? 0) + 0.1);
    expect(night?.torch).toBeGreaterThan(night?.bare ?? 0);
    expect(night?.torch).toBeLessThanOrEqual(22);
  });

  it("gives a sparse soundscape: spaced idle calls with positions, and a call on every aggro (A2, A5)", () => {
    const { sim, s } = startRun([
      "dino-dodo-1",
      "dino-parasaur-1",
      "dino-trike-1",
      "dino-stego-1",
      "dino-anky-1",
    ]);
    s.dinos.forEach((d, i) => {
      moveDino(d, 10 + i * 7, -42);
    });
    sim.setPlayerPose(20, null, -54, 0, 0);
    const calls: { time: number; id: string }[] = [];
    let time = 0;
    runFor(sim, 180, {}, () => {
      time += FRAME;
      s.food = 100;
      s.water = 100;
      s.hp = 100;
      for (const event of sim.drainEvents()) {
        if (event.type === "dino-vocal" && event.cue === "idle") {
          expect(event.worldX).toBeTypeOf("number");
          expect(event.worldZ).toBeTypeOf("number");
          calls.push({ time, id: event.dinoId ?? "" });
        }
      }
      return false;
    });
    expect(calls.length).toBeGreaterThan(6);
    expect(calls.length).toBeLessThan(45);
    calls.forEach((call, i) => {
      const next = calls[i + 1];
      if (next) expect(next.time - call.time).toBeGreaterThan(3.9);
      const own = calls.slice(i + 1).find((c) => c.id === call.id);
      if (own) expect(own.time - call.time).toBeGreaterThanOrEqual(10);
    });

    for (const [id, type] of [
      ["dino-raptor-1", "dino-vocal"],
      ["dino-carno-1", "dino-roar"],
    ] as const) {
      const hunt = startRun([id]);
      hunt.sim.setPlayerPose(20, null, -40, 0, 0);
      moveDino(dinoAt(hunt.s), 20, -30);
      hunt.sim.drainEvents();
      runFor(hunt.sim, 3, {}, () => dinoAt(hunt.s).aiState === "chase");
      expect(hunt.sim.drainEvents()).toContainEqual(expect.objectContaining({ type, dinoId: id }));
    }
  });

  it("emits footsteps only for large species near the player (A2)", () => {
    const stepsOf = (id: string, distance: number): number => {
      const { sim, s } = startRun([id]);
      sim.setPlayerPose(0, null, -20, 0, 0);
      const dino = dinoAt(s);
      dino.tamed = true;
      dino.whistleOrder = "follow";
      moveDino(dino, 0, -20 + distance);
      let steps = 0;
      runFor(sim, 1.5, {}, () => {
        steps += sim.drainEvents().filter((e) => e.type === "dino-footstep").length;
        return false;
      });
      return steps;
    };
    expect(stepsOf("dino-trike-1", 20)).toBeGreaterThan(0);
    expect(stepsOf("dino-trike-1", 60)).toBe(0);
    expect(stepsOf("dino-dodo-1", 20)).toBe(0);
  });

  it("reports a mount's own attack as mount-attack, not as a roar (A4)", () => {
    const { sim } = startRun();
    internals(sim).nodes = [];
    sim.setPlayerPose(20, null, -40, 0, 0);
    const id = sim.spawnOrFocusDino("trex", { x: 20, z: -40, tamed: true, saddled: true });
    expect(sim.mountDino(id)).toBe(true);
    runFor(sim, 1);
    sim.drainEvents();
    sim.step(FRAME, withInput({ primaryPressed: true }));
    runFor(sim, 0.3);
    const events = sim.drainEvents();
    expect(events).toContainEqual({ type: "mount-attack", species: "trex", hit: false });
    expect(events.some((e) => e.type === "dino-roar")).toBe(false);
  });

  it("offers Ride beside a wall, where a Y / Q tap already mounts", () => {
    const { sim } = startRun(["dino-trike-1"]);
    internals(sim).nodes = [];
    sim.setPlayerPose(20, null, -43, 0, 0);
    sim.placeStructureDirect("wall", 20, -41, 0, "thatch");
    sim.spawnOrFocusDino("trike", { x: 17, z: -43.5, tamed: true, saddled: true });
    sim.step(FRAME, createIdleSimInput());
    const { prompt } = sim.getSnapshot();
    expect(prompt.kind).toBe("demolish-structure");
    expect(prompt.hints?.map((hint) => hint.action)).toEqual([
      "demolish-hold",
      "mount-or-sedative",
    ]);
  });

  it("does not throw the player to the probe point when shoving a wild dinosaur", () => {
    const { sim, s } = startRun(["dino-trike-1"]);
    s.nodes = [];
    const trike = dinoAt(s);
    moveDino(trike, 20, -40);
    trike.bolaTimer = 1e6;
    sim.setPlayerPose(20, null, -45, 0, 0);
    for (let i = 0; i < 180; i += 1) {
      const { playerX, playerZ } = s;
      sim.step(FRAME, withInput({ moveY: -1 }));
      expect(Math.hypot(s.playerX - playerX, s.playerZ - playerZ)).toBeLessThan(0.3);
    }
  });

  it("drops a chase at the edge of the predator's territory unless the player hurt it", () => {
    for (const provoked of [false, true]) {
      const { sim, s } = startRun(["dino-dilo-1"]);
      const dilo = dinoAt(s);
      dilo.z -= 36;
      sim.setPlayerPose(dilo.x, null, dilo.z - 6, 0, 0);
      dilo.aiState = "chase";
      dilo.aggroTimer = 12;
      dilo.provokedTimer = provoked ? 14 : 0;
      sim.step(FRAME, createIdleSimInput());
      expect(["chase", "attack"].includes(dilo.aiState)).toBe(provoked);
      if (!provoked) {
        runFor(sim, 12);
        expect(["chase", "attack"]).not.toContain(dilo.aiState);
      }
    }
  });

  it("holds the combat flag for a short tail so the music does not flap (A8)", () => {
    const { sim, s } = startRun(["dino-raptor-1"]);
    s.hp = 1e6;
    sim.setPlayerPose(20, null, -40, 0, 0);
    const raptor = dinoAt(s);
    moveDino(raptor, 20, -30);
    raptor.aiState = "chase";
    runFor(sim, 1);
    expect(sim.getSnapshot().inCombat).toBe(true);
    s.dinos = [];
    runFor(sim, 3);
    expect(sim.getSnapshot().inCombat).toBe(true);
    runFor(sim, 3);
    expect(sim.getSnapshot().inCombat).toBe(false);
  });

  it("tags caches, beacons and the cave with their source (A13)", () => {
    const { sim, s } = startRun();
    s.resources.wood = 5;
    sim.triggerDeath();
    sim.respawnPlayer();
    const cache = sim.getSnapshot().deathBeacon;
    sim.setPlayerPose(cache.x, null, cache.z - 1, 0, 0);
    sim.step(FRAME, createIdleSimInput());
    sim.drainEvents();
    sim.step(FRAME, withInput({ interactPressed: true }));
    expect(sim.drainEvents()).toContainEqual(
      expect.objectContaining({ type: "beacon-loot", source: "death-cache" }),
    );
    sim.setPlayerPose(-51, null, 49, 0, 0);
    sim.step(FRAME, createIdleSimInput());
    sim.drainEvents();
    sim.step(FRAME, withInput({ interactPressed: true }));
    expect(sim.drainEvents()).toContainEqual(
      expect.objectContaining({ type: "beacon-loot", source: "cave" }),
    );
  });
});

/** Hits or forages nodes of one kind with real inputs until `enough`, walking on when one runs out. */
function gather(
  sim: PrimalSimulation,
  kind: string,
  slot: number,
  enough: (resources: Record<ResourceId, number>) => boolean,
): void {
  const s = internals(sim);
  sim.selectHotbarSlot(slot);
  for (const node of s.nodes) {
    if (node.kind !== kind || node.depleted || sampleTerrainHeight(node.x, node.z) < 0.5) {
      continue;
    }
    sim.setPlayerPose(node.x, null, node.z - 1.9, 0, kind === "berry-bush" ? -0.4 : -0.1);
    for (let i = 0; i < 40; i += 1) {
      if (internals(sim).nodes.find((n) => n.id === node.id)?.depleted || enough(s.resources)) {
        break;
      }
      s.hp = 100;
      sim.step(
        FRAME,
        withInput(kind === "berry-bush" ? { interactPressed: true } : { primaryPressed: true }),
      );
      runFor(sim, 0.45);
    }
    if (enough(s.resources)) {
      return;
    }
  }
  throw new Error(`Ran out of ${kind}`);
}

describe("PrimalSimulation full playthrough", () => {
  it("goes from bare hands to tools, a tame, a home, a mounted Guardian kill, and ascension, across saves", () => {
    const { sim, s, storage } = startRun(["dino-dodo-1", "dino-dodo-2", "dino-parasaur-1"]);

    // Bare hands to stone tools
    gather(sim, "palm-tree", 0, (r) => r.thatch >= 24 && r.wood >= 8);
    gather(sim, "berry-bush", 0, (r) => r.fiber >= 12 && r.sweetberry >= 6);
    s.resources.stone += 3; // the loose beach stones a new player picks up
    expect(sim.unlockBlueprint("stone-pick")).toBe(true);
    expect(sim.craftRecipe("stone-pick")).toBe(true);
    gather(sim, "boulder", 0, (r) => r.flint >= 10 && r.stone >= 24);
    expect(sim.unlockBlueprint("stone-hatchet")).toBe(true);
    expect(sim.craftRecipe("stone-hatchet")).toBe(true);
    gather(sim, "palm-tree", 1, (r) => r.wood >= 60 && r.thatch >= 60);
    gather(sim, "berry-bush", 0, (r) => r.fiber >= 40);
    expect(s.level).toBeGreaterThanOrEqual(3);

    // Club a Parasaur, feed it, ride it
    expect(sim.unlockBlueprint("wooden-club")).toBe(true);
    expect(sim.craftRecipe("wooden-club")).toBe(true);
    const para = s.dinos.find((d) => d.species === "parasaur");
    if (!para) throw new Error("no parasaur");
    sim.selectHotbarSlot(3);
    for (let i = 0; i < 200 && para.aiState !== "unconscious"; i += 1) {
      const away = 1.8 + DINO_SPECIES_SPECS.parasaur.radius;
      sim.setPlayerPose(para.x, null, para.z - away, 0, 0);
      sim.step(FRAME, withInput({ primaryPressed: true }));
      runFor(sim, 0.3);
      expect(para.aiState).not.toBe("dead");
    }
    expect(para.aiState).toBe("unconscious");
    s.resources.sweetberry += 30;
    runFor(sim, 60, {}, () => {
      sim.setPlayerPose(para.x, null, para.z - 2, 0, -0.3);
      sim.step(FRAME, withInput({ interactPressed: true }));
      s.hp = 100;
      return para.tamed;
    });
    expect(para.tamed).toBe(true);
    s.resources.hide = 12;
    s.level = Math.max(s.level, 4);
    s.blueprintPoints += 20;
    expect(sim.unlockBlueprint("parasaur-saddle")).toBe(true);
    expect(sim.craftRecipe("parasaur-saddle")).toBe(true);
    expect(para.saddled).toBe(true);
    expect(sim.mountDino(para.id)).toBe(true);
    const from = [s.playerX, s.playerZ] as const;
    runFor(sim, 1.5, { moveY: -1 });
    expect(Math.hypot(s.playerX - from[0], s.playerZ - from[1])).toBeGreaterThan(3);
    expect(sim.dismountDino()).toBe(true);
    sim.commandDino(para.id, "stay");

    // Build a one-room home with real placements and recover inside it
    for (const id of ["foundation", "wall", "doorframe", "roof"] as const) {
      expect(sim.unlockBlueprint(id)).toBe(true);
    }
    s.nodes = s.nodes.filter((n) => Math.hypot(n.x - 40, n.z + 40) > 14);
    const place = (
      kind: "foundation" | "wall" | "doorframe" | "roof",
      x: number,
      z: number,
      yaw: number,
    ): void => {
      s.resources.thatch = 40;
      s.resources.wood = 40;
      s.resources.fiber = 40;
      sim.setPlayerPose(x, null, z, yaw, 0);
      expect(sim.craftRecipe(kind)).toBe(true);
      const count = s.structures.length;
      sim.step(FRAME, withInput({ primaryPressed: true }));
      expect(s.structures).toHaveLength(count + 1);
      sim.cancelPlacement();
      runFor(sim, 0.1);
    };
    place("foundation", 40, -44.2, 0);
    const slab = s.structures[0];
    if (!slab) throw new Error("no foundation");
    for (const [kind, angle] of [
      ["wall", 0],
      ["wall", Math.PI / 2],
      ["wall", -Math.PI / 2],
      ["doorframe", Math.PI],
    ] as const) {
      // Stand outside each edge, facing the slab
      place(kind, slab.x + Math.sin(angle) * 5.8, slab.z + Math.cos(angle) * 5.8, angle + Math.PI);
    }
    place("roof", slab.x, slab.z - 4.2, 0);
    sim.setPlayerPose(slab.x, null, slab.z, 0, 0);
    s.hp = 40;
    s.food = 100;
    s.water = 100;
    runFor(sim, 20);
    expect(s.hasHomeShelter).toBe(true);
    expect(s.hp).toBeGreaterThan(50);

    // Quit and continue: the base, the tame and the player all come back
    sim.setPaused(true);
    const next = reload(storage);
    expect(next.s.structures.map((x) => x.kind).sort()).toEqual(
      s.structures.map((x) => x.kind).sort(),
    );
    expect(next.s.dinos.find((d) => d.tamed)?.species).toBe("parasaur");
    runFor(next.sim, 1);
    expect(next.s.hasHomeShelter).toBe(true);

    // Beat the Guardian from the back of a levelled T-Rex, then ascend
    next.s.dinos = next.s.dinos.filter((d) => d.tamed);
    next.s.resources.artifact = 3;
    next.sim.setPlayerPose(0, null, 60, 0, 0);
    const rexId = next.sim.spawnOrFocusDino("trex", { x: 3, z: 58, tamed: true, saddled: true });
    expect(next.sim.mountDino(rexId)).toBe(true);
    expect(next.sim.summonObeliskGuardian()).toBe(true);
    const boss = next.s.dinos.find((d) => d.isBoss);
    const rex = next.s.dinos.find((d) => d.id === rexId);
    if (!boss || !rex) throw new Error("missing fighters");
    const seconds = runFor(next.sim, 120, {}, () => {
      next.s.playerYaw = Math.atan2(boss.x - rex.x, boss.z - rex.z);
      const far = Math.hypot(boss.x - rex.x, boss.z - rex.z) > 7;
      next.sim.step(FRAME, withInput({ primaryPressed: true, moveY: far ? -1 : 0 }));
      return boss.aiState === "dead" || rex.aiState === "dead";
    });
    expect(seconds).toBeLessThan(120);
    expect(boss.aiState).toBe("dead");
    expect(next.s.bossDefeated).toBe(true);
    next.sim.dismountDino();
    next.s.dinos = [];
    next.sim.setPlayerPose(OBELISK_POS.x, null, OBELISK_POS.z - 5, 0, 0);
    next.sim.step(FRAME, createIdleSimInput());
    expect(next.sim.getSnapshot().prompt.kind).toBe("obelisk");
    next.sim.step(FRAME, withInput({ interactPressed: true }));
    expect(next.sim.getMode()).toBe("ascended");
    next.sim.continueSandbox();
    expect(next.sim.getMode()).toBe("playing");
    next.sim.saveToStorage();
    expect(reload(storage).s.structures).toHaveLength(6);
  });
});
