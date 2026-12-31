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

test.describe("Teardown (3D Babylon.js)", () => {
  test("launches from scrollable launcher, exercises live controls, captures deterministic heist/demolition/vehicle/map/pause/victory frames & returns to launcher", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Select Card 13 (Teardown, index 12 in 3-column scrollable launcher grid) and launch
    await launchLauncherCard(page, 12, "teardown", 3);

    const babylonCanvas = page.locator(
      'canvas[data-game-runtime="babylon"][data-game-id="teardown"]',
    );
    await expect(babylonCanvas).toBeVisible();
    const box = await babylonCanvas.boundingBox();
    expect(box?.width).toBe(1280);
    expect(box?.height).toBe(720);

    // Wait for progressive loading overlay and all 12 compiled 3D .glb models to finish loading
    await page.waitForFunction(
      () => {
        const state = window.__GAME_DEBUG__?.getState();
        return state?.["loading"] === false && state["modelsReady"] === true;
      },
      undefined,
      { timeout: 30_000 },
    );
    await expect(page.locator('[data-overlay="loading"]')).toBeHidden();

    const initialMetrics = await page.evaluate(() => {
      const state = window.__GAME_DEBUG__?.getState();
      return {
        loadedModels: Number(state?.["loadedModels"] ?? 0),
        totalModels: Number(state?.["totalModels"] ?? 0),
        activeLights: Number(state?.["activeLights"] ?? 99),
      };
    });
    expect(initialMetrics.loadedModels).toBe(12);
    expect(initialMetrics.totalModels).toBe(12);
    expect(initialMetrics.activeLights).toBeLessThanOrEqual(4);

    // 1. Title / Mission Select overlay over golden-hour Lee Chemicals yard
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["selectTitleMission"]?.("lee-chemicals");
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="title"]')).toBeVisible();
    await expect(page.locator('[data-mission-card="lee-chemicals"]')).toBeVisible();
    await expect(page.locator('[data-mission-card="west-point-marina"]')).toBeVisible();
    await expect(page.locator('[data-mission-card="villa-gordon"]')).toBeVisible();
    await expect(page.locator('[data-title-action="start"]')).toBeVisible();
    await expect(page).toHaveScreenshot("teardown-title.png");

    // Live keyboard transitions: cycle mission on title, start heist, walk, cycle tools, open/close Map & Pause
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.invoke("freezeSim", false);
    });
    await waitForAnimationFrames(page, 2);

    await pressKeyHeld(page, "ArrowRight");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["missionId"] === "west-point-marina",
      undefined,
      { timeout: 5_000 },
    );
    await pressKeyHeld(page, "ArrowLeft");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["missionId"] === "lee-chemicals",
      undefined,
      { timeout: 5_000 },
    );

    // Start heist live via Enter
    await pressKeyHeld(page, "Enter");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["mode"] === "playing",
      undefined,
      { timeout: 5_000 },
    );
    await waitForAnimationFrames(page, 2);

    // Move live with KeyW and verify player position updates
    const startPos = await page.evaluate(
      () =>
        window.__GAME_DEBUG__?.getState()?.["playerPos"] as
          { readonly x?: number; readonly z?: number } | undefined,
    );
    await pressKeyHeld(page, "KeyW", 12);
    await waitForAnimationFrames(page, 2);
    const movedPos = await page.evaluate(
      () =>
        window.__GAME_DEBUG__?.getState()?.["playerPos"] as
          { readonly x?: number; readonly z?: number } | undefined,
    );
    const movedDist = Math.hypot(
      (movedPos?.x ?? 0) - (startPos?.x ?? 0),
      (movedPos?.z ?? 0) - (startPos?.z ?? 0),
    );
    expect(movedDist).toBeGreaterThan(0.2);

    // Cycle tools live with KeyF (bumperRight) and back with ShiftLeft (bumperLeft)
    await pressKeyHeld(page, "KeyF");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["selectedTool"] === "spray-can",
      undefined,
      { timeout: 5_000 },
    );
    await pressKeyHeld(page, "ShiftLeft");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["selectedTool"] === "sledgehammer",
      undefined,
      { timeout: 5_000 },
    );

    // Open & close Tactical Blueprint Map live with KeyQ
    await pressKeyHeld(page, "KeyQ");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["mapOpen"] === true,
      undefined,
      { timeout: 5_000 },
    );
    await expect(page.locator('[data-overlay="map"]')).toBeVisible();
    await pressKeyHeld(page, "KeyQ");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["mapOpen"] === false,
      undefined,
      { timeout: 5_000 },
    );

    // Open & resume Pause live with Escape
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["isPaused"] === true,
      undefined,
      { timeout: 5_000 },
    );
    await expect(page.locator('[data-overlay="pause"]')).toBeVisible();
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["isPaused"] === false,
      undefined,
      { timeout: 5_000 },
    );

    // 2. Act I Prep Phase: carved voxel breach in terracotta brick warehouse, wooden plank ramp,
    // yellow spray-paint route arrows, and held Sledgehammer viewmodel (open yard view, clear of Guard Shack)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["startMission"]?.("lee-chemicals", false);
      // Carve a jagged demolition breach into the south terracotta brick wall of Main Warehouse
      actions?.["triggerExplosion"]?.(12.2, 2.1, 22.8, 2.5, 5);
      actions?.["triggerExplosion"]?.(14.0, 1.8, 22.8, 2.0, 5);
      // Place a diagonal wooden plank ramp beside the breach and a bridge spanning into the opening
      actions?.["placePlank"]?.(15.2, 0.85, 25.0, 16.5, 2.35, 22.9);
      actions?.["placePlank"]?.(11.8, 0.82, 25.2, 12.6, 0.82, 21.8);
      // Paint bright yellow spray-paint route arrows on the dark yard asphalt leading straight into the breach
      actions?.["addSprayArrow"]?.(14.2, 0.75, 25.6, Math.PI + 0.34);
      actions?.["addSprayArrow"]?.(13.2, 0.75, 24.0, Math.PI + 0.28);
      actions?.["selectTool"]?.("sledgehammer");
      actions?.["setPose"]?.(15.4, 0.75, 27.6, Math.PI + 0.34, 0.11);
      actions?.["resetVisualPhase"]?.();
      actions?.["clearToast"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud-field="phase"]')).toContainText("PLANNING");
    await expect(page.locator('[data-hud-field="hotbar"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="tool-name"]')).toContainText("SLEDGEHAMMER");
    await expect(page).toHaveScreenshot("teardown-prep-breach.png");

    // 3. Act II 60s Alarm Escape in Villa Gordon: glowing red countdown, peak red alarm vignette &
    // sweeping searchlight, side profile of red container + diagonal plank bridge up to breached 2nd-floor balcony
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["startMission"]?.("villa-gordon", false);
      // Breach the glass curtain wall & cantilevered 2nd-floor balcony railing
      actions?.["triggerExplosion"]?.(17.4, 2.2, 24.4, 2.5, 5);
      actions?.["triggerExplosion"]?.(17.4, 5.7, 25.6, 2.3, 5);
      // Iconic diagonal plank ramp from red container roof up to the 2nd-floor cantilevered balcony
      actions?.["placePlank"]?.(17.4, 3.75, 28.2, 17.4, 5.3, 25.3);
      // High-visibility yellow spray arrows leading across the courtyard terrace toward the breach
      actions?.["addSprayArrow"]?.(22.6, 0.75, 30.8, Math.PI + 0.96);
      actions?.["addSprayArrow"]?.(20.6, 0.75, 29.4, Math.PI + 0.85);
      // Steal first target to arm the real alarm + capture prep snapshot, then dial to peak red vignette pulse (13.25s)
      actions?.["collectTarget"]?.(0);
      actions?.["setAlarmTime"]?.(13.25);
      actions?.["selectTool"]?.("shotgun");
      actions?.["setPose"]?.(25.4, 0.75, 32.0, Math.PI + 0.96, -0.09);
      actions?.["resetVisualPhase"]?.();
      actions?.["clearToast"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud-field="phase"]')).toContainText("ALARM ACTIVE");
    await expect(page.locator('[data-hud-field="timer"]')).toContainText("13.");
    await expect(page).toHaveScreenshot("teardown-alarm-escape.png");

    // 4. Driving the yellow Heavy Dump Truck (3rd-person chase camera in Lee Chemicals)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["startMission"]?.("lee-chemicals", false);
      // Pre-blast an active breach right ahead of the Heavy Dump Truck's path
      actions?.["triggerExplosion"]?.(21.0, 2.0, 29.0, 2.6, 5);
      actions?.["addSprayArrow"]?.(22.6, 0.75, 32.5, Math.PI + 0.22);
      actions?.["enterVehicle"]?.("lc-dump-truck");
      actions?.["resetVisualPhase"]?.();
      actions?.["clearToast"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud-field="vehicle"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="vehicle"]')).toContainText("HEAVY DUMP TRUCK");
    await expect(page).toHaveScreenshot("teardown-vehicle-drive.png");

    // 5. Live hole-aware Tactical Blueprint Map overlay (showing blasted breaches, planks, spray trail, targets)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["startMission"]?.("lee-chemicals", false);
      // Carve multiple breaches across Main Warehouse, Chemical Depot, and Guard Shack
      actions?.["triggerExplosion"]?.(12.8, 2.0, 22.8, 2.7, 5);
      actions?.["triggerExplosion"]?.(31.8, 2.0, 17.5, 2.7, 5);
      actions?.["triggerExplosion"]?.(14.0, 1.8, 29.0, 2.4, 5);
      actions?.["placePlank"]?.(15.6, 0.85, 27.0, 19.0, 3.65, 27.6);
      actions?.["placePlank"]?.(25.5, 0.85, 20.5, 30.8, 0.85, 19.5);
      actions?.["addSprayArrow"]?.(14.5, 0.75, 28.8, Math.PI + 0.25);
      actions?.["addSprayArrow"]?.(20.5, 0.75, 24.0, 1.4);
      actions?.["addSprayArrow"]?.(28.0, 0.75, 21.5, 1.5);
      actions?.["setPose"]?.(26.5, 0.75, 34.0, Math.PI + 0.35, 0.04);
      actions?.["setMapOpen"]?.(true);
      actions?.["resetVisualPhase"]?.();
      actions?.["clearToast"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="map"]')).toBeVisible();
    await expect(page.locator('[data-map-action="close"]')).toBeVisible();
    await expect(page).toHaveScreenshot("teardown-blueprint-map.png");

    // 6. Pause overlay in Keyboard & Mouse mode (0 Xbox SVG glyphs in guide, > 0 keycaps)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setMapOpen"]?.(false);
      actions?.["savePrepSnapshot"]?.();
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["setPaused"]?.(true);
      actions?.["resetVisualPhase"]?.();
      actions?.["clearToast"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="pause"]')).toBeVisible();
    await expect(page.locator('[data-pause-controls="keyboard-mouse"]')).toBeVisible();
    await expect(
      page.locator('[data-pause-controls="keyboard-mouse"] img[data-xbox-glyph]'),
    ).toHaveCount(0);
    const kbmKeycapCount = await page
      .locator('[data-pause-controls="keyboard-mouse"] .td-keycap')
      .count();
    expect(kbmKeycapCount).toBeGreaterThan(0);
    await expect(page).toHaveScreenshot("teardown-pause-kbm.png");

    // 7. Pause overlay in Xbox Gamepad SVG glyph mode (> 0 Xbox SVG glyphs, 0 PC keycaps)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["setInputMode"]?.("xbox");
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-pause-controls="xbox"]')).toBeVisible();
    const xboxGlyphCount = await page
      .locator('[data-pause-controls="xbox"] img[data-xbox-glyph]')
      .count();
    expect(xboxGlyphCount).toBeGreaterThan(0);
    await expect(page.locator('[data-pause-controls="xbox"] .td-keycap')).toHaveCount(0);
    await expect(page).toHaveScreenshot("teardown-pause-xbox.png");

    // 8. Escape Victory summary overlay (3-star clean escape report)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["setPaused"]?.(false);
      // Collect all 3 required + 1 optional target with generous time left for a 3-star report
      actions?.["collectTarget"]?.(0);
      actions?.["collectTarget"]?.(1);
      actions?.["collectTarget"]?.(2);
      actions?.["collectTarget"]?.(3);
      actions?.["setAlarmTime"]?.(28.4);
      actions?.["completeMission"]?.();
      actions?.["resetVisualPhase"]?.();
      actions?.["clearToast"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="victory"]')).toBeVisible();
    await expect(page.locator('[data-victory-action="next"]')).toBeVisible();
    await expect(page.locator('[data-victory-action="launcher"]')).toBeVisible();
    await expect(page).toHaveScreenshot("teardown-victory.png");

    // Clean Return to Launcher via Victory overlay button -> verify Babylon canvas disposed & launcher resumes
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setInputMode"]?.(null);
    });
    await page.locator('[data-victory-action="launcher"]').click();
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
});
