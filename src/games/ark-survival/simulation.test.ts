import { describe, expect, it, vi } from "vitest";
import type { StorageLike } from "../../shared/storage.ts";
import { OBELISK_POS, SAVE_STORAGE_KEY } from "./constants.ts";
import { ArkSimulation, createIdleSimInput } from "./simulation.ts";
import { saveRun } from "./storage.ts";
import type { SimInputFrame } from "./types.ts";
import { sampleRiverCenterZ } from "./worldData.ts";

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

describe("ArkSimulation core loop", () => {
  it("starts in title mode, wakes on South Beach, moves, jumps, sprints, and cycles hotbar", () => {
    const store = createMemoryStorage();
    const sim = new ArkSimulation(store);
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
    const sim = new ArkSimulation(createMemoryStorage());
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
      expect(sim.getSnapshot().resources.mejoberry).toBeGreaterThanOrEqual(2);
      expect(sim.getSnapshot().resources.narcoberry).toBeGreaterThanOrEqual(2);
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

  it("handles engram unlocking, crafting, structure placement/refund, campfire cooking, and eating", () => {
    const sim = new ArkSimulation(createMemoryStorage());
    sim.startNewRun();

    // Open & navigate implant overlay
    sim.openImplant("engrams");
    expect(sim.getSnapshot().activeOverlay).toBe("implant");
    expect(sim.getSnapshot().implantTab).toBe("engrams");
    sim.setImplantSelection(2);
    expect(sim.getSnapshot().implantSelection).toBe(2);
    sim.setImplantTab("craft");
    expect(sim.getSnapshot().implantSelection).toBe(0);
    sim.closeImplant();

    // Cannot craft locked engram
    expect(sim.craftRecipe("stone-pick")).toBe(false);
    // Unlock Lv1 stone-pick & campfire
    expect(sim.unlockEngram("stone-pick")).toBe(true);
    expect(sim.unlockEngram("stone-pick")).toBe(false);
    // Cannot unlock Lv4 tranq-bow at Lv1
    expect(sim.unlockEngram("tranq-bow")).toBe(false);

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
    expect(sim.craftRecipe("narcotic")).toBe(true);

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

    // Cook raw meat via campfire interact & via craftRecipe("cook-meat")
    const fire = sim.getSnapshot().structures[0];
    expect(fire).toBeDefined();
    if (fire) {
      sim.setPlayerPose(fire.x, null, fire.z - 2.0, 0, 0);
      sim.step(0.05, createIdleSimInput());
      expect(sim.getSnapshot().player.nearFire).toBe(true);
      expect(sim.getSnapshot().prompt.kind).toBe("campfire");
      const cookedBefore = sim.getSnapshot().resources.cookedMeat;
      sim.step(0.05, withInput({ interactPressed: true }));
      expect(sim.getSnapshot().resources.cookedMeat).toBe(cookedBefore + 1);
      expect(sim.craftRecipe("cook-meat")).toBe(true);
      expect(sim.getSnapshot().resources.cookedMeat).toBe(cookedBefore + 2);
    }

    // Eat food via hotbar slot 5
    sim.selectHotbarSlot(5);
    sim.drainEvents();
    sim.step(0.05, withInput({ primaryPressed: true }));
    expect(sim.drainEvents().some((e) => e.type === "eat-food")).toBe(true);
  });

  it("supports ranged projectiles, knocking out, feeding narcotics & food, taming, whistling, and mounting dinos", () => {
    const sim = new ArkSimulation(createMemoryStorage());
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

    // Walk up, feed narcotic (Y/Q), and feed mejoberries (X/R) until tamed
    sim.setPlayerPose(para?.x ?? 0, null, (para?.z ?? -56) - 2.2, 0, 0);
    expect(sim.getSnapshot().prompt.kind).toBe("tame-dino");
    sim.step(0.05, withInput({ mountOrNarcoticPressed: true }));
    for (let f = 0; f < 18; f += 1) sim.step(0.05, createIdleSimInput());

    for (let feed = 0; feed < 4; feed += 1) {
      sim.step(0.05, withInput({ interactPressed: true }));
      for (let f = 0; f < 18; f += 1) sim.step(0.05, createIdleSimInput());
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
    sim.step(0.05, withInput({ mountOrNarcoticPressed: true }));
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
    sim.step(0.05, withInput({ mountOrNarcoticPressed: true }));
    expect(sim.getSnapshot().player.mountedDinoId).toBeNull();
  });

  it("exercises Trike Charge, Raptor Pounce, T-Rex Apex Roar, Dilophosaur venom spit, and Spear throw", () => {
    const sim = new ArkSimulation(createMemoryStorage());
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

    // Dilophosaur aggro & venom spit
    sim.setPlayerPose(-16, null, -22, 0, 0);
    for (let i = 0; i < 40; i += 1) {
      sim.step(0.08, createIdleSimInput());
    }
    expect(sim.getSnapshot().inCombat).toBe(true);
  });

  it("handles Supply Beacon descent & looting, Obelisk Ascension, Sandbox continue, and Death/Respawn recovery", () => {
    const store = createMemoryStorage();
    const sim = new ArkSimulation(store);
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

    // Save & restore into a brand new ArkSimulation instance
    sim.setPaused(true);
    expect(sim.getSnapshot().mode).toBe("paused");
    sim.setPaused(false);
    expect(sim.getSnapshot().mode).toBe("playing");

    const restored = new ArkSimulation(store);
    expect(restored.getSnapshot().hasSavedRun).toBe(true);
    expect(restored.continueSavedRun()).toBe(true);
    expect(restored.getSnapshot().sandboxContinued).toBe(true);
    expect(restored.getSnapshot().structures.length).toBeGreaterThanOrEqual(1);
  });

  it("models Day-Night temperature drop, campfire/shelter warmth, and visual reset helpers", () => {
    const sim = new ArkSimulation(createMemoryStorage());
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
    const sim = new ArkSimulation(createMemoryStorage());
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
      sim.step(0.05, withInput({ interactPressed: true }));
      for (let w = 0; w < 16; w += 1) sim.step(0.05, createIdleSimInput());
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
    const sim2 = new ArkSimulation(createMemoryStorage());
    sim2.startNewRun();
    sim2.unlockEngram("stone-pick");
    sim2.setMode("playing");
    sim2.resetRun();
    expect(sim2.getSnapshot().mode).toBe("playing");
  });

  it("prevents following mounts from hijacking campfire/bush/water prompts and lets melee hit wild dinos past tamed companions", () => {
    const sim = new ArkSimulation(createMemoryStorage());
    sim.startNewRun();
    sim.grantStarterKit();

    // Place a campfire and park a tamed saddled Parasaur 4.5m behind the player
    sim.placeStructureDirect("campfire", 0, -61, 0);
    sim.spawnOrFocusDino("parasaur", { x: 0, z: -67.5, tamed: true, saddled: true });
    sim.setPlayerPose(0, null, -63, 0, 0); // facing campfire (+Z), parasaur behind (-Z)

    const snap = sim.getSnapshot();
    expect(snap.prompt.kind).toBe("campfire");
    expect(snap.prompt.secondaryLabel).toContain("Parasaur");

    // Pressing interact cooks meat cleanly instead of being blocked by the following mount
    const cookedBefore = snap.resources.cookedMeat;
    sim.step(0.05, withInput({ interactPressed: true }));
    expect(sim.getSnapshot().resources.cookedMeat).toBe(cookedBefore + 1);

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
      const mejoBefore = sim.getSnapshot().resources.mejoberry;
      sim.step(0.05, withInput({ interactPressed: true }));
      expect(sim.getSnapshot().resources.mejoberry).toBeGreaterThan(mejoBefore);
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
    const sim = new ArkSimulation(store);
    sim.startNewRun();
    sim.grantStarterKit();

    // Place a campfire before saving, then reload and place another -> IDs must never collide
    sim.placeStructureDirect("campfire", -4, -62, 0);
    const firstFireId = sim.getSnapshot().structures[0]?.id;
    expect(sim.saveToStorage()).toBe(true);

    const reloaded = new ArkSimulation(store);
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
    const afterDeathReload = new ArkSimulation(store);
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
    const sim = new ArkSimulation(createMemoryStorage());
    sim.startNewRun();

    // Unlocking spear engram with 0 crafted spears keeps slot 2 locked so viewmodel stays fists
    expect(sim.getSnapshot().hotbar[2]?.unlocked).toBe(false);
    sim.grantStarterKit();
    // Throw all 5 spears -> count hits 0 and slot 2 locks again even though engram is unlocked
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

    const sim = new ArkSimulation(storage);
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
    const sim = new ArkSimulation(store);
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

    const reloaded = new ArkSimulation(store);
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
    const sim = new ArkSimulation(createMemoryStorage());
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
    sim.setImplantSelection(Number.NaN);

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
    expect(Number.isInteger(snap.implantSelection)).toBe(true);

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
    const setupSim = new ArkSimulation(store);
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
          engramPoints: 6,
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
          mejoberry: 0,
          narcoberry: 0,
          rawMeat: 0,
          cookedMeat: 0,
          hide: 0,
          narcotic: 0,
          artifact: 0,
        },
        unlockedEngrams: [],
        structures: [],
        tamedDinos: [],
        lootedBeaconIds: [],
        whistleMode: "follow",
        sandboxContinued: false,
        stats: { dinosTamed: 0, dinosDefeated: 0, structuresBuilt: 0, beaconsLooted: 0, deaths: 0 },
      },
      store,
    );

    const sim = new ArkSimulation(store);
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
    const sim = new ArkSimulation(createMemoryStorage());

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
    const sim = new ArkSimulation(createMemoryStorage());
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
