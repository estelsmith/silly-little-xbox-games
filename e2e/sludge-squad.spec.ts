import { expect, test } from "@playwright/test";
import {
  attachErrorCollectors,
  enterLauncherFromSplash,
  launchLauncherCard,
  pressKeyHeld,
  waitForAnimationFrames,
  waitForAppReady,
  waitForScene,
} from "./helpers.ts";

test.describe("Sludge Squad (3D Babylon.js)", () => {
  test("launches into Outpost Hub, tests range & Barracks terminal, exercises live controls, captures 8 deterministic PS3 frames & returns to launcher", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Select Card 10 (Sludge Squad, index 9 in 3-column scrollable grid) and launch
    await launchLauncherCard(page, 9, "sludge-squad", 3);

    const babylonCanvas = page.locator(
      'canvas[data-game-runtime="babylon"][data-game-id="sludge-squad"]',
    );
    await expect(babylonCanvas).toBeVisible();
    const box = await babylonCanvas.boundingBox();
    expect(box?.width).toBe(1280);
    expect(box?.height).toBe(720);

    // Wait for progressive startup (textures, 3D terrain, 65 PBR .glb models & shader warmup) to finish
    await page.waitForFunction(
      () => {
        const state = window.__GAME_DEBUG__?.getState();
        return state?.["loading"] === false && state["modelsReady"] === true;
      },
      undefined,
      { timeout: 120_000 },
    );

    const initialMetrics = await page.evaluate(() => {
      const state = window.__GAME_DEBUG__?.getState();
      return {
        loading: Boolean(state?.["loading"]),
        tier1Ready: Boolean(state?.["tier1Ready"]),
        loadedModels: Number(state?.["loadedModels"] ?? 0),
        totalModels: Number(state?.["totalModels"] ?? 0),
        activeLights: Number(state?.["activeLights"] ?? 99),
        mode: typeof state?.["mode"] === "string" ? state["mode"] : "",
        hubModal: typeof state?.["hubModal"] === "string" ? state["hubModal"] : "",
      };
    });
    expect(initialMetrics.loading).toBe(false);
    expect(initialMetrics.tier1Ready).toBe(true);
    expect(initialMetrics.loadedModels).toBe(65);
    expect(initialMetrics.totalModels).toBe(65);
    expect(initialMetrics.activeLights).toBeLessThanOrEqual(4);
    expect(initialMetrics.mode).toBe("hub");
    expect(initialMetrics.hubModal).toBe("none");
    await expect(page.locator('[data-overlay="loading"]')).toBeHidden();
    await expect(page.locator('[data-hud-root="playing"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="hub-banner"]')).toBeVisible();

    // 1. Live Firing Range target hit + Playable Outpost Hub showcase (Firing Range, Maverick bay & warm-amber BARRACKS // OPS)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["hitRangeTarget"]?.(1, true);
    });
    await page.waitForFunction(
      () => Number(window.__GAME_DEBUG__?.getState()?.["rangeHits"] ?? 0) >= 1,
      undefined,
      { timeout: 5_000 },
    );
    await expect(page.locator('[data-hud-field="range-badge"]')).toBeVisible();

    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["selectClass"]?.("strike");
      actions?.["setWeapon"]?.("assault-rifle");
      actions?.["setPlayerPose"]?.(-2.5, -83.5, 0.28, 0.03);
      actions?.["resetVisualPhase"]?.();
      actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud-field="hub-banner"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="range-badge"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="vitals"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="hearts"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="weapons"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="melee-stamina"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="melee-stamina"] .tc-melee-pip')).toHaveCount(3);
    await expect(page.locator('[data-hud-field="crosshair"]')).toBeVisible();
    await expect(page).toHaveScreenshot("hub-outpost.png");

    // 2. Barracks // OPS Mission Terminal overlay (3 Operations + 4 Commando Classes + Deploy)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["openBarracks"]?.();
      actions?.["resetVisualPhase"]?.();
      actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["hubModal"] === "barracks",
      undefined,
      { timeout: 5_000 },
    );
    await expect(page.locator('[data-overlay="barracks"]')).toBeVisible();
    await expect(
      page.locator('[data-overlay="barracks"] [data-op-id="sludge-valley"]'),
    ).toBeVisible();
    await expect(page.locator('[data-overlay="barracks"] [data-op-id="red-tide"]')).toBeVisible();
    await expect(page.locator('[data-overlay="barracks"] [data-op-id="slob-blitz"]')).toBeVisible();
    await expect(page.locator('[data-overlay="barracks"] [data-class-id="strike"]')).toBeVisible();
    await expect(
      page.locator('[data-overlay="barracks"] [data-class-id="operator"]'),
    ).toBeVisible();
    await expect(page.locator('[data-overlay="barracks"] [data-class-id="medic"]')).toBeVisible();
    await expect(
      page.locator('[data-overlay="barracks"] [data-class-id="defender"]'),
    ).toBeVisible();
    await expect(
      page.locator('[data-overlay="barracks"] [data-action="deploy-mission"]'),
    ).toBeVisible();
    await expect(page).toHaveScreenshot("hub-barracks-terminal.png");

    // Verify 4-tab Barracks switching (CLASS, LOADOUT, ARMORY, back to PLAY) deterministically
    for (const tab of ["class", "loadout", "armory", "play"] as const) {
      await page.evaluate((nextTab) => {
        window.__GAME_DEBUG__?.getActive()?.actions?.["openBarracksTab"]?.(nextTab);
      }, tab);
      await page.waitForFunction(
        (expected) => window.__GAME_DEBUG__?.getState()?.["barracksTab"] === expected,
        tab,
        { timeout: 5_000 },
      );
    }

    // Click Deploy on Barracks Mission Terminal and verify live transition to Sludge Valley
    await page.locator('[data-overlay="barracks"] [data-action="deploy-mission"]').click();
    await page.waitForFunction(
      () => {
        const state = window.__GAME_DEBUG__?.getState();
        return state?.["mode"] === "playing" && state["hubModal"] === "none";
      },
      undefined,
      { timeout: 5_000 },
    );

    // Live keyboard gameplay beat (with godMode enabled): walk (KeyW), cycle weapon (KeyQ), class skill (KeyF), pause & resume (Escape)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      actions?.["setInputMode"]?.(null);
      dbg?.invoke("godMode", true);
      dbg?.invoke("freezeSim", false);
    });
    await waitForAnimationFrames(page, 2);

    const startPlayer = await page.evaluate(
      () =>
        window.__GAME_DEBUG__?.getState()?.["player"] as
          { readonly x?: number; readonly z?: number } | undefined,
    );
    await pressKeyHeld(page, "KeyW", 10);
    await waitForAnimationFrames(page, 2);
    const movedPlayer = await page.evaluate(
      () =>
        window.__GAME_DEBUG__?.getState()?.["player"] as
          { readonly x?: number; readonly z?: number } | undefined,
    );
    const movedDist = Math.hypot(
      (movedPlayer?.x ?? 0) - (startPlayer?.x ?? 0),
      (movedPlayer?.z ?? 0) - (startPlayer?.z ?? 0),
    );
    expect(movedDist).toBeGreaterThan(0.2);

    // Cycle weapon live with KeyQ (M4-Tactical AR -> Trench Holo Shotgun)
    await pressKeyHeld(page, "KeyQ");
    await page.waitForFunction(() => {
      const player = window.__GAME_DEBUG__?.getState()?.["player"] as
        { readonly activeWeapon?: string } | undefined;
      return player?.activeWeapon === "holo-shotgun";
    });

    // Trigger class tactical skill live with KeyF
    await pressKeyHeld(page, "KeyF");
    await waitForAnimationFrames(page, 2);

    // Pause live with Escape and resume with Escape
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["isPaused"] === true,
      undefined,
      { timeout: 5_000 },
    );
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["isPaused"] === false,
      undefined,
      { timeout: 5_000 },
    );

    // 3. FPS Horde Combat with PS3 gore (wispy blood mist, arterial streaks, ground pools), Holo Shotgun recoil/flash & 3D terrain (zero blocking explosions)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("godMode", false);
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      (actions?.["startMission"] ?? actions?.["startGame"])?.("strike", "sludge-valley");
      actions?.["setPlayerPose"]?.(-4.2, -39.5, -0.02, 0.11);
      actions?.["spawnHorde"]?.(-4.5, -29.0, 9);
      actions?.["resetVisualPhase"]?.();
      // Deterministic 1-2 strike on non-exploding Roamers & Sprinters: AR stagger + close-range Holo Shotgun blast for wispy blood mist, arterial streaks, ground blood pools & crisp muzzle flash
      actions?.["setWeapon"]?.("assault-rifle");
      actions?.["setPlayerPose"]?.(-4.2, -39.5, -0.22, 0.12);
      actions?.["fireShot"]?.();
      actions?.["stepFrame"]?.(0.1);
      actions?.["setWeapon"]?.("holo-shotgun");
      actions?.["setPlayerPose"]?.(-4.2, -39.5, 0.28, 0.24);
      actions?.["fireShot"]?.();
      actions?.["stepFrame"]?.(0.045);
      actions?.["setPlayerPose"]?.(-4.2, -39.5, 0.0, 0.11);
      actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud-root="playing"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="objective"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="spare-parts"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="vitals"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="hearts"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="squad-vitals"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="squad-vitals"] .tc-sq-row')).toHaveCount(3);
    await expect(page.locator('[data-hud-field="weapons"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="melee-stamina"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="melee-stamina"] .tc-melee-pip')).toHaveCount(3);
    await expect(page.locator('[data-hud-field="crosshair"]')).toBeVisible();
    await expect(page).toHaveScreenshot("fps-horde-combat.png");

    // 4. Maverick 4x4 in sunken 3D mud bog with spinning-tire mud rooster-tails, dark marsh water sheen & taut steel winch cable
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      (actions?.["startMission"] ?? actions?.["startGame"])?.("operator", "sludge-valley");
      actions?.["setVehiclePose"]?.(-8.8, -11.6, 0.44, 3.2);
      actions?.["enterVehicle"]?.();
      actions?.["spawnHorde"]?.(-2.5, -3.5, 5);
      actions?.["resetVisualPhase"]?.();
    });
    await page.keyboard.down("KeyW");
    await page.keyboard.down("ShiftLeft");
    try {
      await waitForAnimationFrames(page, 2);
      await page.evaluate(() => {
        const dbg = window.__GAME_DEBUG__;
        const actions = dbg?.getActive()?.actions;
        // Step a brief mud-churning throttle burst with taut winch so wheelSlip elevates and mud rooster-tails spray from rear tires
        actions?.["stepFrame"]?.(0.06);
        actions?.["triggerWinch"]?.("pylon-marsh-cn");
        actions?.["stepFrame"]?.(0.06);
        actions?.["clearToast"]?.();
      });
    } finally {
      await page.keyboard.up("ShiftLeft");
      await page.keyboard.up("KeyW");
    }
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud-field="vehicle-hud"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="mud-badge"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="winch-pill"]')).toBeVisible();
    const vehicleState = await page.evaluate(
      () =>
        window.__GAME_DEBUG__?.getState()?.["vehicle"] as
          | {
              readonly inMud?: boolean;
              readonly winchActive?: boolean;
              readonly wheelSlip?: number;
            }
          | undefined,
    );
    expect(vehicleState?.inMud).toBe(true);
    expect(vehicleState?.winchActive).toBe(true);
    expect(vehicleState?.wheelSlip ?? 0).toBeGreaterThan(0.35);
    await expect(page).toHaveScreenshot("maverick-mud-winch.png");

    // 5. Slob Abomination Boss Fight with Helipad fortification, crimson pustules, Operator Drone & Trench Holo Shotgun
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      (actions?.["startMission"] ?? actions?.["startGame"])?.("operator", "sludge-valley");
      actions?.["setPhase"]?.("boss");
      actions?.["setWeapon"]?.("holo-shotgun");
      actions?.["buildFortification"]?.(0);
      actions?.["spawnBoss"]?.(0, 70);
      actions?.["setPlayerPose"]?.(-3.5, 53.5, 0.14, -0.07);
      actions?.["triggerSkill"]?.();
      actions?.["spawnHorde"]?.(-7, 65, 3);
      actions?.["spawnHorde"]?.(7, 65, 3);
      actions?.["resetVisualPhase"]?.();
      actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud-field="boss-bar"]')).toBeVisible();
    const bossLightsState = await page.evaluate(() => {
      const state = window.__GAME_DEBUG__?.getState();
      return {
        bossVisible: Boolean(state?.["bossVisible"]),
        activeLights: Number(state?.["activeLights"] ?? 99),
      };
    });
    expect(bossLightsState.bossVisible).toBe(true);
    expect(bossLightsState.activeLights).toBeLessThanOrEqual(4);
    await expect(page).toHaveScreenshot("slob-boss-fight.png");

    // 6. Pause overlay in Keyboard & Mouse glyph mode (0 Xbox glyphs, >0 PC keycaps)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["openPause"]?.();
      actions?.["resetVisualPhase"]?.();
      actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="paused"]')).toBeVisible();
    await expect(
      page.locator('[data-pause-controls-card="true"] [data-input-mode="keyboard-mouse"]'),
    ).toBeVisible();
    await expect(page.locator('[data-overlay="paused"] img[data-xbox-glyph]')).toHaveCount(0);
    const kbmKeycapCount = await page
      .locator('[data-pause-controls-card="true"] [data-keycap="true"]')
      .count();
    expect(kbmKeycapCount).toBeGreaterThan(0);
    await expect(page.locator('[data-pause-action="hub"]')).toBeVisible();
    await expect(page.locator('[data-pause-action="hub"]')).toHaveText("RETURN TO OUTPOST HUB");
    await expect(page.locator('[data-pause-action="toggle-audio"]')).toBeVisible();
    await expect(page.locator('[data-pause-action="cycle-sensitivity"]')).toBeVisible();
    await expect(page.locator('[data-pause-action="toggle-invert-y"]')).toBeVisible();
    await expect(page).toHaveScreenshot("pause-kbm.png");

    // 7. Pause overlay in Xbox controller glyph mode (LB, LS, Y, DPAD present; 0 PC keycaps; Return to Outpost Hub)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["setInputMode"]?.("xbox");
    });
    await waitForAnimationFrames(page, 4);
    await expect(
      page.locator('[data-pause-controls-card="true"] [data-input-mode="xbox"]'),
    ).toBeVisible();
    const xboxGlyphCount = await page
      .locator('[data-pause-controls-card="true"] img[data-xbox-glyph]')
      .count();
    expect(xboxGlyphCount).toBeGreaterThan(0);
    expect(
      await page.locator('[data-pause-controls-card="true"] img[data-xbox-glyph="LB"]').count(),
    ).toBeGreaterThan(0);
    expect(
      await page.locator('[data-pause-controls-card="true"] img[data-xbox-glyph="LS"]').count(),
    ).toBeGreaterThan(0);
    expect(
      await page.locator('[data-pause-controls-card="true"] img[data-xbox-glyph="Y"]').count(),
    ).toBeGreaterThan(0);
    expect(
      await page.locator('[data-overlay="paused"] img[data-xbox-glyph="DPAD"]').count(),
    ).toBeGreaterThanOrEqual(1);
    await expect(page.locator('[data-overlay="paused"] [data-keycap="true"]')).toHaveCount(0);
    await expect(page.locator('[data-pause-action="hub"]')).toBeVisible();
    await expect(page.locator('[data-pause-action="hub"]')).toHaveText("RETURN TO OUTPOST HUB");
    await expect(page.locator('[data-pause-action="toggle-audio"]')).toBeVisible();
    await expect(page.locator('[data-pause-action="cycle-sensitivity"]')).toBeVisible();
    await expect(page.locator('[data-pause-action="toggle-invert-y"]')).toBeVisible();
    await expect(page).toHaveScreenshot("pause-xbox.png");

    // Verify Pause settings keyboard/controller nav guard (Left/Right no-op on rows 0..3, mutates rows 4..6)
    await pressKeyHeld(page, "ArrowRight");
    await waitForAnimationFrames(page, 2);
    const pauseGuardState = await page.evaluate(() => {
      const state = window.__GAME_DEBUG__?.getState();
      return {
        focusIndex: Number(state?.["focusIndex"] ?? -1),
        audioMuted: Boolean(state?.["audioMuted"]),
      };
    });
    expect(pauseGuardState.focusIndex).toBe(0);
    expect(pauseGuardState.audioMuted).toBe(false);
    for (let i = 0; i < 4; i += 1) {
      await pressKeyHeld(page, "ArrowDown");
      await waitForAnimationFrames(page, 2);
    }
    await pressKeyHeld(page, "ArrowRight");
    await waitForAnimationFrames(page, 2);
    expect(
      await page.evaluate(() => Boolean(window.__GAME_DEBUG__?.getState()?.["audioMuted"])),
    ).toBe(true);
    await pressKeyHeld(page, "ArrowLeft");
    await waitForAnimationFrames(page, 2);
    expect(
      await page.evaluate(() => Boolean(window.__GAME_DEBUG__?.getState()?.["audioMuted"])),
    ).toBe(false);

    // Verify Floodlight Generator deployment (0 extra Lights) & ThinInstance triple chain explosion batching
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      actions?.["closePause"]?.();
      actions?.["buildFortification"]?.("fort-east-ramp");
      actions?.["setPlayerPose"]?.(6, 56, 0.35, -0.05);
      actions?.["spawnExplosion"]?.(9, 64, 9);
      actions?.["spawnExplosion"]?.(12, 65, 9);
      actions?.["spawnExplosion"]?.(10.5, 68, 9);
      for (let i = 0; i < 6; i += 1) {
        actions?.["stepFrame"]?.(0.06);
      }
    });
    await waitForAnimationFrames(page, 3);
    const perfStats = await page.evaluate(() => {
      const stats = window.__GAME_DEBUG__?.getActive()?.actions?.["getRenderStats"]?.() as
        | {
            readonly loadedModels?: number;
            readonly totalModels?: number;
            readonly activeLights?: number;
            readonly explosionFireInstances?: number;
            readonly explosionSmokeInstances?: number;
          }
        | undefined;
      return stats ?? null;
    });
    expect(perfStats).not.toBeNull();
    expect(perfStats?.loadedModels).toBe(65);
    expect(perfStats?.totalModels).toBe(65);
    expect(perfStats?.activeLights ?? 99).toBeLessThanOrEqual(4);
    expect(perfStats?.explosionFireInstances ?? 0).toBeGreaterThan(0);
    expect(perfStats?.explosionSmokeInstances ?? 0).toBeGreaterThan(0);

    // Verify OP 02 Daylight Church + Thunder 1P Cab cam, OP 03 Neon Motel + Cataclysm, Sniper Scope ADS & Special Infected (<= 4 lights)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["startOperation"]?.("church-damned", "strike", "thunder");
      actions?.["enterVehicle"]?.();
      actions?.["setVehicleCameraMode"]?.("cab");
    });
    await waitForAnimationFrames(page, 2);
    const op2Metrics = await page.evaluate(() => {
      const state = window.__GAME_DEBUG__?.getState();
      return {
        biomeId: state?.["biomeId"],
        vehicleKind: state?.["vehicleKind"],
        vehicleCameraMode: state?.["vehicleCameraMode"],
        activeLights: Number(state?.["activeLights"] ?? 99),
      };
    });
    expect(op2Metrics.biomeId).toBe("church-damned");
    expect(op2Metrics.vehicleKind).toBe("thunder");
    expect(op2Metrics.vehicleCameraMode).toBe("cab");
    expect(op2Metrics.activeLights).toBeLessThanOrEqual(4);

    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      actions?.["startOperation"]?.("neon-motel", "medic", "ambulance");
      actions?.["triggerCataclysm"]?.();
      actions?.["spawnSpecials"]?.();
      actions?.["setSniperAds"]?.(true);
    });
    await waitForAnimationFrames(page, 2);
    const op3Metrics = await page.evaluate(() => {
      const state = window.__GAME_DEBUG__?.getState();
      const cam = state?.["camera"] as { readonly fov?: number } | undefined;
      return {
        biomeId: state?.["biomeId"],
        vehicleKind: state?.["vehicleKind"],
        cataclysmStormActive: Boolean(state?.["cataclysmStormActive"]),
        sniperScopeActive: Boolean(state?.["sniperScopeActive"]),
        fov: cam?.fov ?? 1,
        activeLights: Number(state?.["activeLights"] ?? 99),
      };
    });
    expect(op3Metrics.biomeId).toBe("neon-motel");
    expect(op3Metrics.vehicleKind).toBe("ambulance");
    expect(op3Metrics.cataclysmStormActive).toBe(true);
    expect(op3Metrics.sniperScopeActive).toBe(true);
    expect(op3Metrics.fov).toBeLessThan(0.5);
    expect(op3Metrics.activeLights).toBeLessThanOrEqual(4);

    // 8. Mission Victory overlay with S rank, Outpost Hub & Launcher buttons over Extraction Helipad
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["closePause"]?.();
      (actions?.["startMission"] ?? actions?.["startGame"])?.("operator", "sludge-valley");
      actions?.["triggerExtraction"]?.();
      actions?.["setPlayerPose"]?.(0, 62, 0, -0.05);
      (actions?.["forceWin"] ?? actions?.["triggerVictory"])?.();
      actions?.["resetVisualPhase"]?.();
      actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="gameover"]')).toBeVisible();
    await expect(page.locator('[data-gameover-field="rank"]')).toHaveText("S");
    await expect(page.locator('[data-gameover-action="hub"]')).toBeVisible();
    await expect(page.locator('[data-gameover-action="hub"]')).toHaveText("RETURN TO OUTPOST HUB");
    await expect(page.locator('[data-gameover-action="launcher"]')).toBeVisible();
    await expect(page.locator('[data-gameover-action="launcher"]')).toHaveText(
      "RETURN TO LAUNCHER",
    );
    await expect(page).toHaveScreenshot("mission-victory.png");

    // Clean Return to Launcher via Victory overlay button -> verify Babylon runtime disposed
    await page.locator('[data-gameover-action="launcher"]').click();
    await waitForScene(page, "launcher");
    await page.waitForFunction(() => window.__GAME_DEBUG__?.getActive() === null, undefined, {
      timeout: 5_000,
    });
    await expect(babylonCanvas).toHaveCount(0);

    // Verify Excalibur Launcher stays responsive after returning
    await pressKeyHeld(page, "ArrowLeft");
    await waitForAnimationFrames(page, 3);

    errors.assertNoErrors();
  });

  test("turns the drawn gun with the aim on all three vehicles and draws the boss during the fight", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const errors = attachErrorCollectors(page);
    await page.addInitScript(() => {
      const buttons = Array.from({ length: 17 }, () => ({
        pressed: false,
        touched: false,
        value: 0,
      }));
      const pad = { index: 0, id: "e2e", connected: true, mapping: "standard", buttons };
      navigator.getGamepads = () => {
        const aimX = Number(document.documentElement.dataset["e2eAimX"] ?? 0);
        return [{ ...pad, axes: [0, 0, aimX, 0], timestamp: performance.now() }] as never;
      };
    });
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);
    await launchLauncherCard(page, 9, "sludge-squad", 3);
    await page.waitForFunction(
      () => {
        const state = window.__GAME_DEBUG__?.getState();
        return state?.["loading"] === false && state["modelsReady"] === true;
      },
      undefined,
      { timeout: 120_000 },
    );
    const readDrawn = () =>
      page.evaluate(() => {
        const dbg = window.__GAME_DEBUG__;
        const stats = dbg?.getActive()?.actions?.["getRenderStats"]?.() as
          { readonly gunYaw?: number | null; readonly bossMeshes?: number } | undefined;
        const camera = dbg?.getState()?.["camera"] as { readonly yaw?: number } | undefined;
        return {
          gunYaw: stats?.gunYaw ?? Number.NaN,
          cameraYaw: camera?.yaw ?? Number.NaN,
          bossMeshes: stats?.bossMeshes ?? -1,
        };
      });
    const angleBetween = (a: number, b: number) =>
      Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

    for (const kind of ["maverick", "thunder", "ambulance"]) {
      await page.evaluate((vehicle) => {
        const dbg = window.__GAME_DEBUG__;
        const actions = dbg?.getActive()?.actions;
        actions?.["startMission"]?.("strike", "sludge-valley");
        dbg?.invoke("godMode", true);
        dbg?.invoke("freezeSim", false);
        actions?.["setVehicleKind"]?.(vehicle);
        actions?.["enterVehicle"]?.();
        actions?.["setVehicleCameraMode"]?.("chase");
      }, kind);
      await waitForAnimationFrames(page, 8);
      const before = await readDrawn();
      expect(angleBetween(before.gunYaw, before.cameraYaw), kind).toBeLessThan(0.25);
      // Swing the right stick until the view has come round by a good quarter turn
      await page.evaluate(() => (document.documentElement.dataset["e2eAimX"] = "1"));
      await page.waitForFunction(
        (from) => {
          const camera = window.__GAME_DEBUG__?.getState()?.["camera"] as
            { yaw: number } | undefined;
          const turned = (camera?.yaw ?? from) - from;
          return Math.abs(Math.atan2(Math.sin(turned), Math.cos(turned))) > 1.7;
        },
        before.cameraYaw,
        { timeout: 10_000 },
      );
      await page.evaluate(() => (document.documentElement.dataset["e2eAimX"] = "0"));
      await waitForAnimationFrames(page, 8);
      const after = await readDrawn();
      expect(angleBetween(after.gunYaw, before.gunYaw), kind).toBeGreaterThan(1.3);
      expect(angleBetween(after.gunYaw, after.cameraYaw), kind).toBeLessThan(0.25);
    }

    // The boss is really among the drawn meshes, both on the way in and while he attacks
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      actions?.["startMission"]?.("strike", "sludge-valley");
      dbg?.invoke("godMode", true);
      actions?.["setPhase"]?.("boss");
    });
    await waitForAnimationFrames(page, 10);
    expect((await readDrawn()).bossMeshes).toBeGreaterThan(0);
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["triggerBossCharge"]?.();
    });
    await waitForAnimationFrames(page, 12);
    expect((await readDrawn()).bossMeshes).toBeGreaterThan(0);

    errors.assertNoErrors();
  });
});
