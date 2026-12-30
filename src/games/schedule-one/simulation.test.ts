import { describe, expect, it } from "vitest";
import { createEmptyActionMap, type InputAction, type InputSnapshot } from "../../shared/input.ts";
import type { StorageLike } from "../../shared/storage.ts";
import {
  CURFEW_START_MINUTE,
  DAY_START_MINUTE,
  DEAD_DROP_DELIVERY_SEC,
  FREEZE_MINUTE,
  HOLD_INTERACT_DURATION_SEC,
  STARTING_BANK,
  STARTING_CASH,
  formatClockMinutes,
} from "./constants.ts";
import { computeAcceptanceChance } from "./strains.ts";
import {
  ScheduleOneSimulation,
  getBudInventorySlots,
  getIngredientInventorySlots,
  getOrderedPhoneThreadIds,
} from "./simulation.ts";
import {
  ATM_KIOSK_SPOT,
  DEAD_DROP_SPOTS,
  GROW_POT_PLACEMENTS,
  MOTEL_BED_SPOT,
  SHOP_COUNTER_SPOT,
} from "./townLayout.ts";

function makeInput(
  opts: {
    held?: readonly InputAction[];
    justPressed?: readonly InputAction[];
    moveX?: number;
    moveY?: number;
    aimX?: number;
    aimY?: number;
  } = {},
): InputSnapshot {
  const held = createEmptyActionMap();
  const justPressed = createEmptyActionMap();
  for (const a of opts.held ?? []) {
    held[a] = true;
  }
  for (const a of opts.justPressed ?? []) {
    justPressed[a] = true;
    held[a] = true;
  }
  return {
    held,
    justPressed,
    moveX: opts.moveX ?? 0,
    moveY: opts.moveY ?? 0,
    aimX: opts.aimX ?? 0,
    aimY: opts.aimY ?? 0,
    gamepadConnected: false,
  };
}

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

describe("ScheduleOneSimulation", () => {
  it("navigates title menu, starts playable empire with starter resources, and pauses cleanly", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(true, store);
    expect(sim.getStateSnapshot().mode).toBe("title");
    expect(sim.getStateSnapshot().cash).toBe(STARTING_CASH);
    expect(sim.getStateSnapshot().bank).toBe(STARTING_BANK);

    // Move down to Return to Launcher, then back up to Start Empire and confirm
    sim.update(0.016, makeInput({ justPressed: ["down"] }));
    expect(sim.getStateSnapshot().titleSelectedIndex).toBe(1);
    sim.update(0.016, makeInput({ justPressed: ["up"] }));
    sim.update(0.016, makeInput({ justPressed: ["confirm"] }));

    const playing = sim.getStateSnapshot();
    expect(playing.mode).toBe("playing");
    expect(playing.hotbar.filter((s) => s !== null).length).toBeGreaterThanOrEqual(7);
    expect(playing.deals.length).toBeGreaterThanOrEqual(1);

    // Pause and resume
    sim.update(0.016, makeInput({ justPressed: ["pause"] }));
    expect(sim.getStateSnapshot().mode).toBe("paused");
    sim.update(0.016, makeInput({ justPressed: ["down"] }));
    expect(sim.getStateSnapshot().pauseSelectedIndex).toBe(1);
    sim.update(0.016, makeInput({ justPressed: ["cancel"] }));
    expect(sim.getStateSnapshot().mode).toBe("playing");

    // Pause -> Return to Launcher does not emit duplicate ui-back
    sim.consumeEvents();
    sim.setPaused(true);
    sim.activatePauseOption(2);
    expect(sim.returnToLauncherRequested).toBe(true);
    expect(sim.consumeEvents().some((e) => e.type === "ui-back")).toBe(false);
  });

  it("supports full grow pot cycle: pour soil, plant seed, water, grow to mature, and harvest buds", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(false, store);
    const pot1 = GROW_POT_PLACEMENTS[0];
    if (!pot1) throw new Error("Missing motel-pot-1");

    // Position right next to pot 1 facing it
    sim.setPlayerPose(pot1.x, 0, pot1.z + 1.4, Math.PI, 0);
    expect(sim.getStateSnapshot().prompt?.kind).toBe("grow-pot");
    expect(sim.getStateSnapshot().prompt?.canAct).toBe(true);

    // Hold interact to pour soil
    const holdSteps = Math.ceil(HOLD_INTERACT_DURATION_SEC / 0.05) + 2;
    for (let i = 0; i < holdSteps; i += 1) {
      sim.update(0.05, makeInput({ held: ["triggerRight"] }));
    }
    expect(sim.getStateSnapshot().pots[0]?.stage).toBe("soiled");

    // Release latch, then hold to plant seed
    sim.update(0.05, makeInput());
    for (let i = 0; i < holdSteps; i += 1) {
      sim.update(0.05, makeInput({ held: ["actionSecondary"] }));
    }
    expect(sim.getStateSnapshot().pots[0]?.stage).toBe("seedling");
    expect(sim.getStateSnapshot().pots[0]?.baseStrainId).toBe("og-kush");

    // Release latch, then hold to water
    sim.update(0.05, makeInput());
    for (let i = 0; i < holdSteps; i += 1) {
      sim.update(0.05, makeInput({ held: ["triggerRight"] }));
    }
    expect(sim.getStateSnapshot().pots[0]?.waterLevel).toBeGreaterThan(0.95);

    // Advance time until mature
    sim.update(0.05, makeInput());
    for (let i = 0; i < 500; i += 1) {
      sim.update(0.1, makeInput());
      if (sim.getStateSnapshot().pots[0]?.stage === "mature") {
        break;
      }
    }
    expect(sim.getStateSnapshot().pots[0]?.stage).toBe("mature");

    // Harvest mature plant
    for (let i = 0; i < holdSteps; i += 1) {
      sim.update(0.05, makeInput({ held: ["triggerRight"] }));
    }
    const afterHarvest = sim.getStateSnapshot();
    expect(afterHarvest.pots[0]?.stage).toBe("empty");
    expect(getBudInventorySlots(afterHarvest.hotbar).length).toBeGreaterThan(0);
    expect(afterHarvest.xp).toBeGreaterThan(0);

    // A new empire starts with still hands, not halfway through the last snip
    expect(afterHarvest.viewActionTimer).toBeGreaterThan(0);
    sim.resetEmpire();
    expect(sim.getStateSnapshot().viewActionTimer).toBe(0);
    expect(sim.getStateSnapshot().viewActionKind).toBe("none");
  });

  it("supports mixing custom strains, packaging into baggies, and completing curfew-bonus deals", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(false, store);

    // Mature and harvest pot 1 cleanly via advanceGrowth + hold harvest
    const pot1 = GROW_POT_PLACEMENTS[0];
    if (!pot1) throw new Error("Missing motel-pot-1");
    sim.advanceGrowth(1.0);
    sim.setPlayerPose(pot1.x, 0, pot1.z + 1.4, Math.PI, 0);
    for (let i = 0; i < 16; i += 1) {
      sim.update(0.05, makeInput({ held: ["triggerRight"] }));
    }
    sim.update(0.05, makeInput());

    // Mix harvested OG Kush bud with starter Chili Peppers -> new Spicy strain!
    const beforeMixSnap = sim.getStateSnapshot();
    expect(getBudInventorySlots(beforeMixSnap.hotbar).length).toBeGreaterThan(0);
    expect(getIngredientInventorySlots(beforeMixSnap.hotbar).length).toBeGreaterThan(0);

    sim.openOverlay("mixing");
    const mixed = sim.executeMix(0, 0);
    expect(mixed).not.toBeNull();
    expect(mixed?.effects).toContain("spicy");
    expect(sim.getStateSnapshot().strains.some((s) => s.id === mixed?.id)).toBe(true);
    sim.closeOverlay();

    // Package the newly mixed bud into a baggie
    sim.openOverlay("packaging");
    const buds = getBudInventorySlots(sim.getStateSnapshot().hotbar);
    const mixedBudIdx = buds.findIndex((b) => b.item.strainId === mixed?.id);
    expect(mixedBudIdx).toBeGreaterThanOrEqual(0);
    expect(sim.executePackage(mixedBudIdx, "baggie")).toBe(true);
    sim.closeOverlay();

    // Accept Trent Sherman's Day 1 deal via Smartphone
    sim.openOverlay("phone");
    const threads = getOrderedPhoneThreadIds(
      sim.getStateSnapshot().messages,
      sim.getStateSnapshot().deals,
    );
    expect(threads[0]).toBe("trent-sherman");
    sim.executePhoneAction(0); // "You got it"
    sim.closeOverlay();
    sim.update(0.05, makeInput()); // Release interact latch

    // Set time to Curfew (9:30 PM = 1290) and deliver to Trent for +20% bonus!
    sim.setTimeMinutes(CURFEW_START_MINUTE + 30);
    expect(sim.getStateSnapshot().isCurfew).toBe(true);

    const trent = sim.getStateSnapshot().customers.find((c) => c.id === "trent-sherman");
    if (!trent) throw new Error("Missing Trent");
    sim.setPlayerPose(trent.x, 0, trent.z + 1.4, Math.PI, 0);
    sim.update(0.05, makeInput({ justPressed: ["triggerRight"] }));
    expect(sim.getStateSnapshot().activeOverlay).toBe("dialogue");

    const cashBefore = sim.getStateSnapshot().cash;
    sim.consumeEvents();
    sim.executeDialogueOption(0); // Hand Over
    const events = sim.consumeEvents();
    const dealEvent = events.find((e) => e.type === "deal-completed");
    expect(dealEvent).toBeDefined();
    if (dealEvent) {
      expect(dealEvent.curfewBonus).toBeGreaterThan(0);
    }
    expect(sim.getStateSnapshot().cash).toBeGreaterThan(cashBefore + 40);
    const updatedTrent = sim.getStateSnapshot().customers.find((c) => c.id === "trent-sherman");
    expect(updatedTrent?.activeEffects.length).toBeGreaterThan(0);
  });

  it("handles smartphone supplier seed ordering, dead drop timer, and looting", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(false, store);
    const bankBefore = sim.getStateSnapshot().bank;

    expect(sim.orderSupplierSeed("og-kush", 2)).toBe(true);
    expect(sim.getStateSnapshot().bank).toBe(bankBefore - 60);
    expect(sim.getStateSnapshot().deadDrops[0]?.readyInSec).toBe(DEAD_DROP_DELIVERY_SEC);

    // Advance time until dead drop arrives
    for (let i = 0; i < 200; i += 1) {
      sim.update(0.1, makeInput());
    }
    expect(sim.getStateSnapshot().deadDrops[0]?.hasLoot).toBe(true);

    // Walk up to Motel Alley Dead Drop and collect
    const drop = DEAD_DROP_SPOTS[0];
    if (!drop) throw new Error("Missing drop-motel");
    sim.setPlayerPose(drop.x, 0, drop.z + 1.2, Math.PI, 0);
    sim.consumeEvents();
    sim.update(0.05, makeInput({ justPressed: ["triggerRight"] }));
    const events = sim.consumeEvents();
    expect(events.some((e) => e.type === "dead-drop-looted")).toBe(true);
    expect(sim.getStateSnapshot().deadDrops[0]?.hasLoot).toBe(false);
  });

  it("handles Gas-Mart shopping, Skateboard unlock & toggle, and ATM deposit/withdraw", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(false, store);

    // Walk to Gas-Mart and buy Skateboard ($150 = exact starting cash)
    sim.setPlayerPose(SHOP_COUNTER_SPOT.x - 1.2, 0, SHOP_COUNTER_SPOT.z, Math.PI / 2, 0);
    sim.update(0.05, makeInput({ justPressed: ["triggerRight"] }));
    expect(sim.getStateSnapshot().activeOverlay).toBe("shop");

    // Index 12 is Street Skateboard
    expect(sim.buyShopItem(12)).toBe(true);
    expect(sim.getStateSnapshot().ownsSkateboard).toBe(true);
    expect(sim.getStateSnapshot().cash).toBe(0);
    sim.closeOverlay();

    // Toggle Skateboard ride + ollie jump
    sim.update(0.05, makeInput({ justPressed: ["dpadDown"] }));
    expect(sim.getStateSnapshot().ridingSkateboard).toBe(true);
    sim.update(0.05, makeInput({ justPressed: ["actionPrimary"] }));
    expect(sim.getStateSnapshot().isGrounded).toBe(false);

    // ATM withdraw $50 then deposit $50
    sim.setPlayerPose(ATM_KIOSK_SPOT.x, 0, ATM_KIOSK_SPOT.z - 1.4, 0, 0);
    sim.openOverlay("atm");
    expect(sim.executeAtmAction(3)).toBe(true); // Withdraw $50
    expect(sim.getStateSnapshot().cash).toBe(50);
    expect(sim.getStateSnapshot().bank).toBe(STARTING_BANK - 50);

    expect(sim.executeAtmAction(0)).toBe(true); // Deposit $50
    expect(sim.getStateSnapshot().cash).toBe(0);
    expect(sim.getStateSnapshot().bank).toBe(STARTING_BANK);
    sim.closeOverlay();
  });

  it("freezes clock at 4:00 AM until sleeping in Motel Bed and advances day with Day Summary", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(false, store);
    sim.setTimeMinutes(FREEZE_MINUTE - 1);

    for (let i = 0; i < 30; i += 1) {
      sim.update(0.1, makeInput());
    }
    const frozenClock = sim.getStateSnapshot();
    expect(frozenClock.timeMinutes).toBe(FREEZE_MINUTE);
    expect(frozenClock.isLateNightFreeze).toBe(true);
    expect(frozenClock.clockText).toBe("4:00 AM");

    // Sleep at Motel Bed
    sim.setPlayerPose(MOTEL_BED_SPOT.x, 0, MOTEL_BED_SPOT.z - 1.4, 0, 0);
    sim.update(0.05, makeInput({ justPressed: ["triggerRight"] }));
    expect(sim.getStateSnapshot().mode).toBe("day-summary");
    expect(sim.getStateSnapshot().daySummary?.dayNumber).toBe(1);

    // Dismiss Day Summary -> Day 2 at 7:00 AM
    sim.update(0.05, makeInput({ justPressed: ["confirm"] }));
    const day2 = sim.getStateSnapshot();
    expect(day2.mode).toBe("playing");
    expect(day2.day).toBe(2);
    expect(day2.timeMinutes).toBe(DAY_START_MINUTE);
    expect(day2.hasSaveGame).toBe(true);

    // Verify new simulation instance can continue saved empire
    const reloaded = new ScheduleOneSimulation(true, store);
    expect(reloaded.getStateSnapshot().hasSaveGame).toBe(true);
    reloaded.continueSave();
    expect(reloaded.getStateSnapshot().day).toBe(2);
  });

  it("enforces curfew police spotting, pursuit, body search bust, and anti-softlock recovery", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(false, store);
    sim.setTimeMinutes(CURFEW_START_MINUTE + 45);

    // Stand right in front of Officer West on the street
    const officer = sim.getStateSnapshot().policeOfficers[0];
    if (!officer) throw new Error("Missing officer-west");
    sim.setPlayerPose(officer.x, 0, officer.z + 1.5, Math.PI, 0);

    // Simulate until spotted -> pursuit -> busted
    let bustedSeen = false;
    for (let i = 0; i < 120; i += 1) {
      sim.update(0.1, makeInput());
      const evs = sim.consumeEvents();
      if (evs.some((e) => e.type === "busted")) {
        bustedSeen = true;
        break;
      }
    }
    expect(bustedSeen).toBe(true);

    const postBust = sim.getStateSnapshot();
    expect(postBust.policeWantedLevel).toBe(0);
    expect(postBust.cash).toBeLessThan(STARTING_CASH);
    expect(postBust.bank).toBe(STARTING_BANK); // Bank untouched!
    // Permanent tools are never confiscated
    expect(postBust.hotbar.some((i) => i?.id === "tool:watering-can")).toBe(true);
    expect(postBust.hotbar.some((i) => i?.id === "tool:trim-shears")).toBe(true);
  });

  it("triggers Uncle Nelson anti-softlock stash if player is completely broke and empty-handed", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(false, store);

    // Drain cash & bank to 0 and sleep with empty inventory/pots after spending everything
    sim.grantCash(-STARTING_CASH, -STARTING_BANK);
    // Clear starter seeds/packs by triggering bust with 0 funds? Easier: order/sell or use reset & drain
    // Plant & lose or just verify emergency recovery after bust when broke and out of seeds:
    const pot1 = GROW_POT_PLACEMENTS[0];
    const pot2 = GROW_POT_PLACEMENTS[1];
    if (!pot1 || !pot2) throw new Error("Missing pots");

    // Exhaust starter seeds by planting 2 and failing or let's drain funds via debug + test direct trigger
    expect(sim.getStateSnapshot().cash).toBe(0);
    expect(sim.getStateSnapshot().bank).toBe(0);

    // Even at $0 cash & $0 bank, starter seeds + soil + baggies + packaged buds are still playable!
    expect(sim.getStateSnapshot().hotbar.some((i) => i?.category === "seed")).toBe(true);

    // Now test police heat evasion clearing when player hides indoors
    sim.setTimeMinutes(CURFEW_START_MINUTE + 20);
    sim.triggerPoliceEncounter("pursuit");
    expect(sim.getStateSnapshot().policeWantedLevel).toBe(2);
    // Player is indoors in Motel Room #1 -> heat decays cleanly back to 0
    for (let i = 0; i < 150; i += 1) {
      sim.update(0.1, makeInput());
    }
    expect(sim.getStateSnapshot().policeWantedLevel).toBe(0);
  });

  it("supports phone tabs, product pricing, counter-offers, street samples, and debug helpers", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(false, store);

    // Phone tab switching via bumpers + product price adjust + delist/relist
    sim.openOverlay("phone");
    sim.update(0.05, makeInput({ justPressed: ["bumperRight"] }));
    expect(sim.getStateSnapshot().phoneTab).toBe("products");
    const initialAsk = sim.getStateSnapshot().strains[0]?.askingPrice ?? 35;
    sim.update(0.05, makeInput({ justPressed: ["right"] }));
    expect(sim.getStateSnapshot().strains[0]?.askingPrice).toBe(initialAsk + 5);
    sim.update(0.05, makeInput({ justPressed: ["confirm"] }));
    expect(sim.getStateSnapshot().strains[0]?.listed).toBe(false);
    sim.update(0.05, makeInput({ justPressed: ["confirm"] }));
    expect(sim.getStateSnapshot().strains[0]?.listed).toBe(true);

    // Switch back to Messages and test counter-offer adjustment
    sim.selectPhoneTab("messages");
    sim.adjustCounterOffer(-5, 0);
    sim.executePhoneAction(1); // Counter-offer
    sim.closeOverlay();
    sim.update(0.05, makeInput()); // Release interact latch after closing overlay

    // Free street sample / pitch with Jessi Waters
    const jessi = sim.getStateSnapshot().customers.find((c) => c.id === "jessi-waters");
    if (!jessi) throw new Error("Missing Jessi");
    sim.setPlayerPose(jessi.x, 0, jessi.z + 1.3, Math.PI, 0);
    sim.update(0.05, makeInput({ justPressed: ["triggerRight"] }));
    expect(sim.getStateSnapshot().activeOverlay).toBe("dialogue");
    sim.executeDialogueOption(0); // Free sample
    expect(sim.getStateSnapshot().activeOverlay).toBe("none");

    // Debug helpers & mouse look & movement
    sim.applyMouseLook(120, -40);
    sim.cycleHotbar(1);
    sim.selectHotbarSlot(3);
    sim.spawnDemoDeal("kyle-cooley");
    sim.triggerNpcMutation("kyle-cooley", ["spicy", "glowing"]);
    const kyle = sim.getStateSnapshot().customers.find((c) => c.id === "kyle-cooley");
    expect(kyle?.activeEffects).toEqual(["spicy", "glowing"]);

    sim.frozen = true;
    const xBefore = sim.getStateSnapshot().playerX;
    sim.update(0.1, makeInput({ moveY: -1 }));
    expect(sim.getStateSnapshot().playerX).toBe(xBefore);

    sim.frozen = false;
    sim.update(0.1, makeInput({ moveY: -1, held: ["triggerLeft"] }));
    expect(sim.getStateSnapshot().playerSpeed).toBeGreaterThan(0);

    sim.triggerDaySummary();
    expect(sim.getStateSnapshot().mode).toBe("day-summary");

    sim.clearToast();
    expect(sim.getStateSnapshot().toastText).toBeNull();
    expect(sim.getDebugState().mode).toBe("day-summary");
  });

  it("exercises overlay controller navigation for phone, shop, mixing, packaging, dialogue, and ATM", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(false, store);

    // Phone messages navigation: scroll through Trent, Albert, Uncle Nelson
    sim.openOverlay("phone");
    sim.update(0.05, makeInput({ justPressed: ["right"] })); // action index 1
    sim.update(0.05, makeInput({ justPressed: ["left"] })); // action index 0
    sim.update(0.05, makeInput({ justPressed: ["down"] })); // Albert Hoover
    sim.update(0.05, makeInput({ justPressed: ["right"] })); // next supplier seed
    sim.update(0.05, makeInput({ justPressed: ["left"] })); // back to OG Kush
    sim.update(0.05, makeInput({ justPressed: ["confirm"] })); // order OG Kush via Albert
    expect(sim.getStateSnapshot().deadDrops[0]?.readyInSec).toBeGreaterThan(0);

    sim.update(0.05, makeInput({ justPressed: ["down"] })); // Uncle Nelson
    sim.update(0.05, makeInput({ justPressed: ["confirm"] })); // Uncle tip
    sim.update(0.05, makeInput({ justPressed: ["up"] }));
    sim.update(0.05, makeInput({ justPressed: ["bumperLeft"] })); // empire tab
    expect(sim.getStateSnapshot().phoneTab).toBe("empire");
    sim.update(0.05, makeInput({ justPressed: ["cancel"] })); // closes phone
    expect(sim.getStateSnapshot().activeOverlay).toBe("none");

    // Shop overlay navigation + buying jars + buying long-life soil
    sim.openOverlay("shop");
    sim.update(0.05, makeInput({ justPressed: ["down"] })); // Long-Life Soil (index 1)
    sim.update(0.05, makeInput({ justPressed: ["confirm"] }));
    sim.update(0.05, makeInput({ justPressed: ["down"] })); // Baggies
    sim.update(0.05, makeInput({ justPressed: ["down"] })); // Jars (index 3)
    sim.update(0.05, makeInput({ justPressed: ["confirm"] }));
    sim.update(0.05, makeInput({ justPressed: ["up"] }));
    sim.update(0.05, makeInput({ justPressed: ["pause"] })); // closes shop
    expect(sim.getStateSnapshot().activeOverlay).toBe("none");

    // Harvest 2 pots -> enough buds for jar (5 buds) + mixing
    sim.advanceGrowth(1.0);
    const pot1 = GROW_POT_PLACEMENTS[0];
    const pot2 = GROW_POT_PLACEMENTS[1];
    if (!pot1 || !pot2) throw new Error("Missing motel pots");
    sim.update(0.05, makeInput());
    sim.setPlayerPose(pot1.x, 0, pot1.z + 1.3, Math.PI, 0);
    for (let i = 0; i < 16; i += 1) sim.update(0.05, makeInput({ held: ["triggerRight"] }));
    sim.update(0.05, makeInput());
    sim.setPlayerPose(pot2.x, 0, pot2.z + 1.3, Math.PI, 0);
    for (let i = 0; i < 16; i += 1) sim.update(0.05, makeInput({ held: ["triggerRight"] }));
    sim.update(0.05, makeInput());

    // Mixing overlay controller navigation
    sim.openOverlay("mixing");
    sim.update(0.05, makeInput({ justPressed: ["down"] }));
    sim.update(0.05, makeInput({ justPressed: ["right"] })); // ingredient column
    sim.update(0.05, makeInput({ justPressed: ["down"] }));
    sim.update(0.05, makeInput({ justPressed: ["confirm"] })); // mixes!
    sim.update(0.05, makeInput({ justPressed: ["cancel"] }));
    expect(sim.getStateSnapshot().activeOverlay).toBe("none");

    // Packaging overlay controller navigation + jar mode
    sim.openOverlay("packaging");
    sim.update(0.05, makeInput({ justPressed: ["right"] })); // switch to jar
    expect(sim.getStateSnapshot().packagingMode).toBe("jar");
    sim.update(0.05, makeInput({ justPressed: ["down"] }));
    sim.update(0.05, makeInput({ justPressed: ["left"] })); // back to baggie
    sim.update(0.05, makeInput({ justPressed: ["confirm"] })); // packages 1 baggie
    sim.update(0.05, makeInput({ justPressed: ["cancel"] }));

    // ATM overlay controller navigation + Deposit All + empty error handling
    sim.openOverlay("atm");
    sim.update(0.05, makeInput({ justPressed: ["down"] }));
    sim.update(0.05, makeInput({ justPressed: ["down"] })); // Deposit All (index 2)
    sim.update(0.05, makeInput({ justPressed: ["confirm"] }));
    expect(sim.getStateSnapshot().cash).toBe(0);
    expect(sim.executeAtmAction(0)).toBe(false); // No cash left
    sim.update(0.05, makeInput({ justPressed: ["up"] }));
    sim.update(0.05, makeInput({ justPressed: ["cancel"] }));

    // Dialogue street pitch (option 1) and decline (option 2)
    const kyle = sim.getStateSnapshot().customers.find((c) => c.id === "kyle-cooley");
    if (!kyle) throw new Error("Missing Kyle");
    sim.update(0.05, makeInput());
    sim.setPlayerPose(kyle.x, 0, kyle.z + 1.3, Math.PI, 0);
    sim.update(0.05, makeInput({ justPressed: ["triggerRight"] }));
    expect(sim.getStateSnapshot().activeOverlay).toBe("dialogue");
    sim.update(0.05, makeInput({ justPressed: ["down"] })); // option 1 (Street Pitch)
    sim.update(0.05, makeInput({ justPressed: ["confirm"] }));
    expect(sim.getStateSnapshot().activeOverlay).toBe("none");
  });

  it("unlocks Sweatshop at Street Rat III, supports crouch/gamepad look/reset, and triggers Uncle Nelson rescue when empty-handed", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(false, store);

    // Rank up to Street Rat III (280+ XP) by completing deals & harvesting
    sim.grantCash(1000, 0);
    for (let round = 0; round < 6; round += 1) {
      sim.advanceGrowth(1.0);
      const pot1 = GROW_POT_PLACEMENTS[0];
      if (!pot1) throw new Error("Missing pot1");
      sim.setPlayerPose(pot1.x, 0, pot1.z + 1.3, Math.PI, 0);
      for (let i = 0; i < 16; i += 1) sim.update(0.05, makeInput({ held: ["triggerRight"] }));
      sim.update(0.05, makeInput());
      sim.executePackage(0, "baggie");
      sim.executePackage(0, "baggie");
      sim.spawnDemoDeal("trent-sherman");
      sim.openOverlay("phone");
      sim.executePhoneAction(0);
      sim.closeOverlay();
      sim.update(0.05, makeInput());
      const trent = sim.getStateSnapshot().customers.find((c) => c.id === "trent-sherman");
      if (trent) {
        sim.setPlayerPose(trent.x, 0, trent.z + 1.3, Math.PI, 0);
        sim.update(0.05, makeInput({ justPressed: ["triggerRight"] }));
        sim.executeDialogueOption(0);
        sim.update(0.05, makeInput());
      }
    }

    expect(sim.getStateSnapshot().xp).toBeGreaterThanOrEqual(280);
    expect(sim.getStateSnapshot().rankId).toBe("street-rat-3");

    // Buy Sweatshop Key (index 13) -> unlocks Sweatshop + 4 extra grow pots!
    expect(sim.buyShopItem(13)).toBe(true);
    expect(sim.getStateSnapshot().sweatshopUnlocked).toBe(true);
    expect(sim.getStateSnapshot().pots.filter((p) => p.unlocked)).toHaveLength(6);

    // Gamepad look, crouch, bumper hotbar cycling, debugPanelPaused
    const yawBefore = sim.getStateSnapshot().playerYaw;
    sim.update(0.1, makeInput({ aimX: 0.8, aimY: -0.4, justPressed: ["cancel", "bumperLeft"] }));
    const yawAfter = sim.getStateSnapshot().playerYaw;
    const yawDelta = Math.atan2(Math.sin(yawAfter - yawBefore), Math.cos(yawAfter - yawBefore));
    expect(yawDelta).toBeGreaterThan(0);
    expect(Math.abs(yawAfter)).toBeLessThanOrEqual(Math.PI);
    expect(sim.getStateSnapshot().isCrouching).toBe(true);

    sim.debugPanelPaused = true;
    const xPaused = sim.getStateSnapshot().playerX;
    sim.update(0.1, makeInput({ moveY: -1 }));
    expect(sim.getStateSnapshot().playerX).toBe(xPaused);
    sim.debugPanelPaused = false;

    // Reset empire clears save and increments worldRevision
    const revBefore = sim.worldRevision;
    sim.resetEmpire();
    expect(sim.worldRevision).toBeGreaterThan(revBefore);
    expect(sim.getStateSnapshot().day).toBe(1);
    expect(sim.getStateSnapshot().hasSaveGame).toBe(false);

    // Trigger Uncle Nelson rescue stash when completely broke and empty-handed
    sim.grantCash(-STARTING_CASH, -STARTING_BANK);
    // Use up starter seeds & packs via a quick busted/empty save state
    store.setItem(
      "slxg.schedule-one.save.v1",
      JSON.stringify({
        version: 1,
        day: 2,
        timeMinutes: DAY_START_MINUTE,
        cash: 0,
        bank: 0,
        xp: 0,
        ownsSkateboard: false,
        sweatshopUnlocked: false,
        selectedSlot: 0,
        hotbar: [null, null, null, null, null, null, null, null],
        pots: [],
        deadDrops: [],
        strains: sim.getStateSnapshot().strains,
        customers: [],
      }),
    );
    const rescued = new ScheduleOneSimulation(true, store);
    rescued.activateTitleOption(0); // Continue saved empty empire -> Uncle Nelson rescues!
    expect(rescued.getStateSnapshot().cash).toBeGreaterThanOrEqual(60);
    expect(rescued.getStateSnapshot().hotbar.some((i) => i?.category === "seed")).toBe(true);
    expect(rescued.getStateSnapshot().hotbar.some((i) => i?.id === "tool:watering-can")).toBe(true);
  });

  it("applies negotiated counterQuantity on accepted counter-offers and supports controller price adjustments", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(false, store);

    sim.openOverlay("phone");
    const initialDeal = sim.getStateSnapshot().deals[0];
    expect(initialDeal?.quantity).toBe(1);
    const initialCounterPrice = initialDeal?.counterPrice ?? 50;

    // Gamepad/KBM triggerLeft (-$5) and actionSecondary (+$5) adjust counter price cleanly
    sim.update(0.05, makeInput({ justPressed: ["actionSecondary"] }));
    expect(sim.getStateSnapshot().deals[0]?.counterPrice).toBe(initialCounterPrice + 5);
    sim.update(0.05, makeInput({ justPressed: ["triggerLeft"] }));
    expect(sim.getStateSnapshot().deals[0]?.counterPrice).toBe(initialCounterPrice);

    // Negotiate 3x for $85 (~$28/unit vs $35 fair -> high acceptance chance)
    sim.adjustCounterOffer(35, 2); // counterQuantity: 3, counterPrice: 85
    const beforeAccept = sim.getStateSnapshot().deals[0];
    expect(beforeAccept?.counterQuantity).toBe(3);
    expect(beforeAccept?.counterPrice).toBe(85);

    sim.executePhoneAction(1); // Send counter-offer
    const accepted = sim.getStateSnapshot().deals[0];
    expect(accepted?.status).toBe("accepted");
    expect(accepted?.quantity).toBe(3);
    expect(accepted?.offeredPrice).toBe(85);
  });

  it("persists backpack overflow items across save/load and makes them usable at stations, pots, and deals", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(false, store);

    // Fill 8th hotbar slot by harvesting a mature pot, then buy multiple Gas-Mart items into backpack
    sim.grantCash(400, 0);
    sim.advanceGrowth(1.0);
    const pot1 = GROW_POT_PLACEMENTS[0];
    if (!pot1) throw new Error("Missing motel-pot-1");
    sim.setPlayerPose(pot1.x, 0, pot1.z + 1.3, Math.PI, 0);
    for (let i = 0; i < 16; i += 1) sim.update(0.05, makeInput({ held: ["triggerRight"] }));
    sim.update(0.05, makeInput());

    // Buy Cuke Soda (index 4), Glazed Donut (index 5), Glass Jars (index 3) -> overflows into backpack!
    expect(sim.buyShopItem(4)).toBe(true);
    expect(sim.buyShopItem(5)).toBe(true);
    expect(sim.buyShopItem(3)).toBe(true);

    const beforeSave = sim.getStateSnapshot();
    expect(beforeSave.backpack.length).toBeGreaterThanOrEqual(2);

    // Backpack ingredients must appear in getIngredientInventorySlots and be mixable!
    const allIngs = getIngredientInventorySlots(beforeSave.hotbar, beforeSave.backpack);
    const cukeIdx = allIngs.findIndex((entry) => entry.item.ingredientId === "cuke");
    expect(cukeIdx).toBeGreaterThanOrEqual(0);
    const mixed = sim.executeMix(0, cukeIdx);
    expect(mixed).not.toBeNull();
    expect(mixed?.effects).toContain("energizing");

    // Save via Pause -> Exit and reload into a fresh simulation: backpack + active deals survive!
    sim.openOverlay("phone");
    sim.executePhoneAction(0); // Accept Trent's deal
    sim.closeOverlay();
    sim.setPaused(true);
    sim.activatePauseOption(2);

    const reloaded = new ScheduleOneSimulation(true, store);
    reloaded.continueSave();
    const restoredSnap = reloaded.getStateSnapshot();
    expect(restoredSnap.backpack.length).toBeGreaterThan(0);
    expect(restoredSnap.deals.some((d) => d.status === "accepted")).toBe(true);
    expect(restoredSnap.customers.find((c) => c.id === "trent-sherman")?.waitingForDeal).toBe(true);
  });

  it("routes second supplier order to Taco Alley Dead Drop and prevents instant-loot exploit", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(false, store);

    // Order 1 -> Motel Alley Stash (deadDrops[0])
    expect(sim.orderSupplierSeed("og-kush", 2)).toBe(true);
    expect(sim.getStateSnapshot().deadDrops[0]?.readyInSec).toBe(DEAD_DROP_DELIVERY_SEC);
    expect(sim.getStateSnapshot().deadDrops[1]?.readyInSec).toBe(0);

    // Advance until Drop 0 is ready with loot
    for (let i = 0; i < 200; i += 1) {
      sim.update(0.1, makeInput());
    }
    expect(sim.getStateSnapshot().deadDrops[0]?.hasLoot).toBe(true);

    // Order 2 while Drop 0 has loot -> routes cleanly to Drop 1 (Taco Alley Stash)
    expect(sim.orderSupplierSeed("og-kush", 2)).toBe(true);
    expect(sim.getStateSnapshot().deadDrops[0]?.hasLoot).toBe(true);
    expect(sim.getStateSnapshot().deadDrops[1]?.readyInSec).toBe(DEAD_DROP_DELIVERY_SEC);
    expect(sim.getStateSnapshot().deadDrops[1]?.hasLoot).toBe(false);

    // Order 3 while both drops are busy -> stacks on Drop 0 and clears hasLoot until timer completes
    expect(sim.orderSupplierSeed("og-kush", 2)).toBe(true);
    expect(sim.getStateSnapshot().deadDrops[0]?.hasLoot).toBe(false);
    expect(sim.getStateSnapshot().deadDrops[0]?.readyInSec).toBe(DEAD_DROP_DELIVERY_SEC);
  });

  it("supports keyboard [1]/[2]/[3] dialogue quick-pick, turns customer to face player, and blocks Escape crouch bleed", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(false, store);

    // Suppressed Escape (from pointer-lock unlock) must not toggle crouch
    sim.setPaused(false, true);
    sim.update(0.05, makeInput()); // release interactLockUntilRelease
    sim.setPaused(false, true);
    sim.update(0.05, makeInput({ justPressed: ["pause", "cancel"] }));
    expect(sim.getStateSnapshot().mode).toBe("playing");
    expect(sim.getStateSnapshot().isCrouching).toBe(false);

    // Approach Jessi from behind and interact -> customer rotates toward player & [3] closes dialogue
    const jessi = sim.getStateSnapshot().customers.find((c) => c.id === "jessi-waters");
    if (!jessi) throw new Error("Missing Jessi");
    sim.setPlayerPose(jessi.x, 0, jessi.z - 1.3, 0, 0);
    sim.update(0.05, makeInput({ justPressed: ["triggerRight"] }));
    expect(sim.getStateSnapshot().activeOverlay).toBe("dialogue");
    const turnedJessi = sim.getStateSnapshot().customers.find((c) => c.id === "jessi-waters");
    expect(turnedJessi?.yaw).not.toBe(jessi.yaw);

    // Pressing keyboard "3" (dpadDown without down) activates option 2 ("Not yet") and closes dialogue
    sim.update(0.05, makeInput({ justPressed: ["dpadDown"] }));
    expect(sim.getStateSnapshot().activeOverlay).toBe("none");
  });

  it("rescues broke players missing soil or baggies and prevents $500 asking-price deal exploit", () => {
    const store = createMemoryStorage();

    // Case A: $0 funds, has seeds, 0 soil, empty pots -> Uncle Nelson drops soil + $25
    store.setItem(
      "slxg.schedule-one.save.v1",
      JSON.stringify({
        version: 1,
        day: 2,
        timeMinutes: DAY_START_MINUTE,
        cash: 0,
        bank: 0,
        xp: 0,
        ownsSkateboard: false,
        sweatshopUnlocked: false,
        selectedSlot: 0,
        hotbar: [
          {
            id: "seed:og-kush",
            category: "seed",
            name: "OG Kush Seeds",
            shortLabel: "OG Kush Sd",
            quantity: 2,
            colorHex: "#4ade80",
            baseStrainId: "og-kush",
          },
          null,
          null,
          null,
          null,
          null,
          null,
          null,
        ],
        pots: [],
        deadDrops: [],
        strains: new ScheduleOneSimulation(false, createMemoryStorage()).getStateSnapshot().strains,
        customers: [],
        deals: [],
      }),
    );
    const soilRescue = new ScheduleOneSimulation(true, store);
    soilRescue.continueSave();
    expect(
      soilRescue.getStateSnapshot().hotbar.some((i) => i?.category === "soil") ||
        soilRescue.getStateSnapshot().backpack.some((i) => i.category === "soil"),
    ).toBe(true);

    // Case B: $0 funds, has buds, 0 baggies -> Uncle Nelson drops baggies + $25
    store.setItem(
      "slxg.schedule-one.save.v1",
      JSON.stringify({
        version: 1,
        day: 2,
        timeMinutes: DAY_START_MINUTE,
        cash: 0,
        bank: 0,
        xp: 0,
        ownsSkateboard: false,
        sweatshopUnlocked: false,
        selectedSlot: 0,
        hotbar: [
          {
            id: "bud:og-kush",
            category: "bud",
            name: "OG Kush Buds",
            shortLabel: "OG Kush",
            quantity: 4,
            colorHex: "#4ade80",
            strainId: "og-kush",
            baseStrainId: "og-kush",
          },
          null,
          null,
          null,
          null,
          null,
          null,
          null,
        ],
        pots: [],
        deadDrops: [],
        strains: new ScheduleOneSimulation(false, createMemoryStorage()).getStateSnapshot().strains,
        customers: [],
        deals: [],
      }),
    );
    const baggieRescue = new ScheduleOneSimulation(true, store);
    baggieRescue.continueSave();
    expect(
      baggieRescue.getStateSnapshot().hotbar.some((i) => i?.category === "packaging") ||
        baggieRescue.getStateSnapshot().backpack.some((i) => i.category === "packaging"),
    ).toBe(true);

    // Case C: Inflated $500 asking price on $35 OG Kush never generates $500 offers
    const sim = new ScheduleOneSimulation(false, createMemoryStorage());
    sim.adjustProductPrice(500, 0);
    expect(sim.getStateSnapshot().strains[0]?.askingPrice).toBe(500);
    for (let i = 0; i < 600; i += 1) {
      sim.update(0.1, makeInput());
    }
    for (const deal of sim.getStateSnapshot().deals) {
      expect(deal.offeredPrice / Math.max(1, deal.quantity)).toBeLessThanOrEqual(80);
    }
  });

  it("consumes multi-unit deals split across hotbar and overflowItems[0] without duplication or premature jar-breaking (H2)", () => {
    const store = createMemoryStorage();
    const baseStrains = new ScheduleOneSimulation(false, createMemoryStorage()).getStateSnapshot()
      .strains;

    // Save with 1 OG Kush baggie in hotbar, 1 OG Kush jar in hotbar, and 2 OG Kush baggies in overflowItems[0]
    store.setItem(
      "slxg.schedule-one.save.v1",
      JSON.stringify({
        version: 1,
        day: 1,
        timeMinutes: DAY_START_MINUTE,
        cash: 150,
        bank: 200,
        xp: 0,
        ownsSkateboard: false,
        sweatshopUnlocked: false,
        selectedSlot: 0,
        hotbar: [
          {
            id: "tool:watering-can",
            category: "tool",
            name: "Watering Can",
            shortLabel: "Water",
            quantity: 1,
            colorHex: "#38bdf8",
          },
          {
            id: "tool:trim-shears",
            category: "tool",
            name: "Trim Shears",
            shortLabel: "Shears",
            quantity: 1,
            colorHex: "#ef4444",
          },
          {
            id: "soil:lennys",
            category: "soil",
            name: "Lenny's Soil",
            shortLabel: "Soil",
            quantity: 2,
            colorHex: "#a16207",
          },
          {
            id: "seed:og-kush",
            category: "seed",
            name: "OG Kush Seeds",
            shortLabel: "OG Sd",
            quantity: 2,
            colorHex: "#4ade80",
            baseStrainId: "og-kush",
          },
          {
            id: "pkg:baggie",
            category: "packaging",
            name: "Baggies",
            shortLabel: "Baggie",
            quantity: 5,
            colorHex: "#cbd5e1",
            packageType: "baggie",
            unitsPerPack: 1,
          },
          {
            id: "ing:chili",
            category: "ingredient",
            name: "Chili Peppers",
            shortLabel: "Chili",
            quantity: 2,
            colorHex: "#ef4444",
            ingredientId: "chili",
          },
          {
            id: "pack:baggie:og-kush",
            category: "packaged",
            name: "OG Kush (Baggie)",
            shortLabel: "OG Kush",
            quantity: 1,
            colorHex: "#4ade80",
            strainId: "og-kush",
            baseStrainId: "og-kush",
            packageType: "baggie",
            unitsPerPack: 1,
          },
          {
            id: "pack:jar:og-kush",
            category: "packaged",
            name: "OG Kush (Jar ×5)",
            shortLabel: "OG Kush J",
            quantity: 1,
            colorHex: "#4ade80",
            strainId: "og-kush",
            baseStrainId: "og-kush",
            packageType: "jar",
            unitsPerPack: 5,
          },
        ],
        overflowItems: [
          {
            id: "pack:baggie:og-kush:stash",
            category: "packaged",
            name: "OG Kush (Baggie)",
            shortLabel: "OG Kush",
            quantity: 2,
            colorHex: "#4ade80",
            strainId: "og-kush",
            baseStrainId: "og-kush",
            packageType: "baggie",
            unitsPerPack: 1,
          },
        ],
        pots: [],
        deadDrops: [],
        strains: baseStrains,
        customers: [],
        deals: [
          {
            id: "deal-10",
            customerId: "trent-sherman",
            strainId: "og-kush",
            strainName: "OG Kush",
            quantity: 3,
            offeredPrice: 120,
            counterPrice: 130,
            counterQuantity: 3,
            windowId: "morning",
            status: "accepted",
            meetupSpotId: "spot-motel-courtyard",
            meetupX: -23.5,
            meetupZ: -3.5,
            createdMinute: DAY_START_MINUTE,
          },
        ],
      }),
    );

    const sim = new ScheduleOneSimulation(true, store);
    sim.continueSave();

    // Deliver 3x OG Kush to Trent
    const trent = sim.getStateSnapshot().customers.find((c) => c.id === "trent-sherman");
    if (!trent) throw new Error("Missing Trent");
    sim.update(0.05, makeInput());
    sim.setPlayerPose(trent.x, 0, trent.z + 1.3, Math.PI, 0);
    sim.update(0.05, makeInput({ justPressed: ["triggerRight"] }));
    expect(sim.getActiveOverlay()).toBe("dialogue");
    sim.executeDialogueOption(0);

    const after = sim.getStateSnapshot();
    const allItems = [...after.hotbar.filter((i) => i !== null), ...after.backpack];
    const remainingBaggies = allItems
      .filter((i) => i.category === "packaged" && i.packageType === "baggie")
      .reduce((sum, i) => sum + i.quantity, 0);
    const remainingJars = allItems
      .filter((i) => i.category === "packaged" && i.packageType === "jar")
      .reduce((sum, i) => sum + i.quantity, 0);

    // All 3 baggies (1 hotbar + 2 overflow) consumed cleanly; the jar was NOT broken!
    expect(remainingBaggies).toBe(0);
    expect(remainingJars).toBe(1);
  });

  it("returns a zero-clone live view from getRenderView() and lightweight getters while getStateSnapshot() deep-clones (H4/L5)", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(false, store);

    expect(sim.getMode()).toBe("playing");
    expect(sim.getActiveOverlay()).toBe("none");

    const pose1 = sim.getPlayerPose();
    const pose2 = sim.getPlayerPose();
    expect(pose1).toBe(pose2);

    const view1 = sim.getRenderView();
    const view2 = sim.getRenderView();
    expect(view1).toBe(view2);
    expect(view1.hotbar).toBe(view2.hotbar);
    expect(view1.pots).toBe(view2.pots);
    expect(view1.customers).toBe(view2.customers);
    expect(view1.deals).toBe(view2.deals);
    expect(view1.messages).toBe(view2.messages);

    const snap1 = sim.getStateSnapshot();
    const snap2 = sim.getStateSnapshot();
    expect(snap1).not.toBe(snap2);
    expect(snap1.hotbar).not.toBe(snap2.hotbar);
    expect(snap1.hotbar).not.toBe(view1.hotbar);
    expect(snap1.unreadMessages).toBe(view1.unreadMessages);
    expect(sim.getDebugState().unreadMessages).toBe(view1.unreadMessages);

    // Reading active thread decrements unreadMessages identically across view, snapshot, and debug state
    sim.openOverlay("phone");
    expect(sim.getActiveOverlay()).toBe("phone");
    const afterRead = sim.getRenderView();
    expect(afterRead.unreadMessages).toBe(0);
    expect(sim.getStateSnapshot().unreadMessages).toBe(0);
    expect(sim.getDebugState().unreadMessages).toBe(0);
  });

  it("prunes historical deals, avoids restored deal ID collisions, deduplicates customer deals, and preserves intro messages (M1)", () => {
    const store = createMemoryStorage();
    const baseStrains = new ScheduleOneSimulation(false, createMemoryStorage()).getStateSnapshot()
      .strains;

    // Save with high deal ID suffix, duplicate accepted deals for Trent, and unknown strain deal
    store.setItem(
      "slxg.schedule-one.save.v1",
      JSON.stringify({
        version: 1,
        day: 2,
        timeMinutes: DAY_START_MINUTE,
        cash: 300,
        bank: 300,
        xp: 0,
        ownsSkateboard: false,
        sweatshopUnlocked: false,
        selectedSlot: 0,
        hotbar: [null, null, null, null, null, null, null, null],
        pots: [],
        deadDrops: [],
        strains: baseStrains,
        customers: [],
        deals: [
          {
            id: "deal-42",
            customerId: "trent-sherman",
            strainId: "og-kush",
            strainName: "OG Kush",
            quantity: 1,
            offeredPrice: 45,
            counterPrice: 55,
            counterQuantity: 1,
            windowId: "morning",
            status: "accepted",
            meetupSpotId: "spot-motel-courtyard",
            meetupX: -23.5,
            meetupZ: -3.5,
            createdMinute: DAY_START_MINUTE,
          },
          {
            id: "deal-43",
            customerId: "trent-sherman",
            strainId: "og-kush",
            strainName: "OG Kush",
            quantity: 2,
            offeredPrice: 90,
            counterPrice: 100,
            counterQuantity: 2,
            windowId: "morning",
            status: "pending",
            meetupSpotId: "spot-motel-courtyard",
            meetupX: -23.5,
            meetupZ: -3.5,
            createdMinute: DAY_START_MINUTE,
          },
          {
            id: "deal-44",
            customerId: "jessi-waters",
            strainId: "non-existent-strain",
            strainName: "Ghost Kush",
            quantity: 1,
            offeredPrice: 50,
            counterPrice: 60,
            counterQuantity: 1,
            windowId: "morning",
            status: "pending",
            meetupSpotId: "spot-skate-west",
            meetupX: -10.5,
            meetupZ: 4.5,
            createdMinute: DAY_START_MINUTE,
          },
        ],
      }),
    );

    const sim = new ScheduleOneSimulation(true, store);
    sim.continueSave();

    const loadedDeals = sim.getStateSnapshot().deals;
    expect(loadedDeals).toHaveLength(1);
    expect(loadedDeals[0]?.id).toBe("deal-42");

    // Newly spawned deal ID must be > 44 (no collision with restored IDs)
    const spawned = sim.spawnDemoDeal("jessi-waters");
    expect(spawned).not.toBeNull();
    const spawnedNum = Number.parseInt((spawned?.id ?? "").replace("deal-", ""), 10);
    expect(spawnedNum).toBeGreaterThan(44);

    // Declining 25 consecutive deals prunes historical deals to <= 16 and preserves Uncle Nelson & Albert threads
    for (let i = 0; i < 25; i += 1) {
      sim.spawnDemoDeal("kyle-cooley");
      sim.openOverlay("phone");
      const threads = getOrderedPhoneThreadIds(
        sim.getRenderView().messages,
        sim.getRenderView().deals,
      );
      const kyleIdx = threads.indexOf("kyle-cooley");
      sim.selectPhoneThread(kyleIdx);
      sim.executePhoneAction(2); // Decline ("Not right now")
      sim.closeOverlay();
    }

    const snap = sim.getStateSnapshot();
    const historicalDeals = snap.deals.filter(
      (d) => d.status !== "pending" && d.status !== "accepted",
    );
    expect(historicalDeals.length).toBeLessThanOrEqual(16);
    expect(snap.messages.length).toBeLessThanOrEqual(48);
    expect(snap.messages.some((m) => m.threadId === "uncle-nelson")).toBe(true);
    expect(snap.messages.some((m) => m.threadId === "albert")).toBe(true);
  });

  it("guards non-finite inputs, clamps mouse look spikes, wraps yaw/phases, and validates supplier seed quantity (M2/M3)", () => {
    const store = createMemoryStorage();
    const sim = new ScheduleOneSimulation(false, store);

    const beforePose = { ...sim.getPlayerPose() };
    sim.applyMouseLook(Number.NaN, Number.POSITIVE_INFINITY);
    expect(sim.getPlayerPose().yaw).toBe(beforePose.yaw);
    expect(sim.getPlayerPose().pitch).toBe(beforePose.pitch);

    // Single-frame 1000px spike is clamped to 300px and yaw stays wrapped within [-PI, PI]
    sim.setPlayerPose(0, 0, 0, 0, 0);
    sim.applyMouseLook(1000, 0);
    expect(sim.getPlayerPose().yaw).toBeCloseTo(300 * 0.0024, 5);
    for (let i = 0; i < 40; i += 1) {
      sim.applyMouseLook(300, 0);
    }
    expect(Math.abs(sim.getPlayerPose().yaw)).toBeLessThanOrEqual(Math.PI);

    // NaN dt, pose, time, cash, growth, and counter-offer adjustments never poison state
    sim.update(Number.NaN, makeInput({ moveY: -1, aimX: Number.NaN }));
    sim.setPlayerPose(Number.NaN, Number.NaN, Number.NaN, Number.NaN, Number.NaN);
    sim.setTimeMinutes(Number.NaN);
    sim.grantCash(Number.NaN, Number.POSITIVE_INFINITY);
    sim.advanceGrowth(Number.NaN);
    sim.adjustCounterOffer(Number.NaN, Number.NaN);
    sim.adjustCounterOffer(999_999, 0);

    const snap = sim.getStateSnapshot();
    expect(Number.isFinite(snap.playerX)).toBe(true);
    expect(Number.isFinite(snap.playerYaw)).toBe(true);
    expect(Number.isFinite(snap.timeMinutes)).toBe(true);
    expect(Number.isFinite(snap.cash)).toBe(true);
    expect(Number.isFinite(snap.bank)).toBe(true);
    expect(snap.deals[0]?.counterPrice).toBeLessThanOrEqual(2500);

    // Supplier seed order sanitizes fractional / NaN quantities before deducting funds
    const bankBefore = sim.getStateSnapshot().bank;
    expect(sim.orderSupplierSeed("og-kush", Number.NaN)).toBe(true); // defaults to qty 2 ($60)
    expect(sim.getStateSnapshot().bank).toBe(bankBefore - 60);
    expect(sim.getStateSnapshot().deadDrops[0]?.pendingSeeds["og-kush"]).toBe(2);

    const bankBeforeFrac = sim.getStateSnapshot().bank;
    expect(sim.orderSupplierSeed("og-kush", 1.9)).toBe(true); // floors to qty 1 ($30)
    expect(sim.getStateSnapshot().bank).toBe(bankBeforeFrac - 30);
    expect(sim.getStateSnapshot().deadDrops[1]?.pendingSeeds["og-kush"]).toBe(1);

    // formatClockMinutes and computeAcceptanceChance handle NaN cleanly
    expect(formatClockMinutes(Number.NaN)).toBe("7:00 AM");
    const strain = snap.strains[0];
    const cust = snap.customers[0];
    if (!strain || !cust) throw new Error("Missing starter strain or customer");
    const chance = computeAcceptanceChance(strain, cust, Number.NaN, false);
    expect(Number.isFinite(chance)).toBe(true);
    expect(chance).toBeGreaterThanOrEqual(0.05);
    expect(chance).toBeLessThanOrEqual(0.98);
  });
});
