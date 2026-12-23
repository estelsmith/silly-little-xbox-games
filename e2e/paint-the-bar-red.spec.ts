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

test.describe("Paint the Bar Red (3D Babylon.js)", () => {
  test("launches into biker bar menu, renders calm vista & brawl chaos, handles live combat, pauses, wins & returns to launcher", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Select Card 6 (Paint the Bar Red, index 5 in 3-column grid) and launch
    await launchLauncherCard(page, 5, "paint-the-bar-red");

    const babylonCanvas = page.locator(
      'canvas[data-game-runtime="babylon"][data-game-id="paint-the-bar-red"]',
    );
    await expect(babylonCanvas).toBeVisible();
    const box = await babylonCanvas.boundingBox();
    expect(box?.width).toBe(1280);
    expect(box?.height).toBe(720);

    // Wait for all 12 compiled 3D .glb models to finish loading into the Babylon scene
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["modelsReady"] === true,
      undefined,
      { timeout: 15_000 },
    );
    const loadedModels = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["loadedModels"] ?? 0),
    );
    expect(loadedModels).toBe(12);

    // 1. Title / Main Menu overlay over the live calm Biker Bar
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["resetRun"]?.(true);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="menu"]')).toBeVisible();
    await expect(page.locator('[data-menu-option="start"]')).toBeVisible();
    await expect(page).toHaveScreenshot("paint-the-bar-red-title.png");

    // 2. Calm Bar first-person establishing vista (rafters, island bar, pool tables, stage, mezzanine, patrons, voxel fists)
    await page.locator('[data-menu-option="start"]').click();
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["mode"] === "playing",
      undefined,
      { timeout: 5_000 },
    );
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["resetRun"]?.(false);
      dbg?.getActive()?.actions?.["clearToast"]?.();
      dbg?.getActive()?.actions?.["setPose"]?.(0.0, 0.0, -7.2, 0.0, -0.02);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud-field="alive"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="hp"]')).toBeVisible();
    await expect(page).toHaveScreenshot("paint-the-bar-red-calm-bar.png");

    // 3. Mid-brawl chaos: Moose Machete mid-swing, KO'd patrons, flying crimson blood voxels & floor/wall splatters
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["resetRun"]?.(false);
      dbg?.getActive()?.actions?.["setPose"]?.(-0.4, 0.0, -2.6, 0.08, -0.05);
      dbg?.getActive()?.actions?.["equipWeapon"]?.("machete");
      dbg?.getActive()?.actions?.["spawnTestChaos"]?.(5);
      dbg?.getActive()?.actions?.["triggerSwing"]?.(true);
      dbg?.getActive()?.actions?.["setSwingProgress"]?.(0.36);
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);

    const brawlState = await page.evaluate(() => window.__GAME_DEBUG__?.getState());
    expect(brawlState?.["brawlActive"]).toBe(true);
    expect(Number(brawlState?.["koCount"] ?? 0)).toBeGreaterThanOrEqual(4);
    expect(Number(brawlState?.["activeBloodVoxels"] ?? 0)).toBeGreaterThan(0);
    expect(Number(brawlState?.["activeBloodDecals"] ?? 0)).toBeGreaterThan(0);
    await expect(page).toHaveScreenshot("paint-the-bar-red-brawl-action.png");

    // 4. Live movement & combat input verification (moving forward + front kick + brawl trigger)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("resetRun");
      dbg?.invoke("freezeSim", false);
    });
    const startZ = await page.evaluate(() => Number(window.__GAME_DEBUG__?.getState()?.["z"] ?? 0));
    await pressKeyHeld(page, "KeyW", 12);
    const movedZ = await page.evaluate(() => Number(window.__GAME_DEBUG__?.getState()?.["z"] ?? 0));
    expect(movedZ).toBeGreaterThan(startZ + 0.35);

    // Position near foreground patron and throw a Front Kick (ShiftLeft) to ignite the brawl live
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setPose"]?.(-2.9, 0.0, -5.0, 0.0, -0.02);
    });
    await waitForAnimationFrames(page, 2);
    await pressKeyHeld(page, "ShiftLeft", 4);
    await waitForAnimationFrames(page, 8);
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["brawlActive"])).toBe(
      true,
    );

    // 5. Pause screen with controls card (verify KBM-only then Xbox-only input switching)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["resetRun"]?.(false);
      dbg?.getActive()?.actions?.["setPose"]?.(0.0, 0.0, -7.2, 0.0, -0.02);
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["isPaused"] === true,
      undefined,
      { timeout: 5_000 },
    );
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="paused"]')).toBeVisible();
    await expect(
      page.locator('[data-pause-controls="true"][data-input-mode="keyboard-mouse"]'),
    ).toBeVisible();
    await expect(page.locator('[data-pause-controls="true"] img[data-xbox-glyph]')).toHaveCount(0);
    await expect(page).toHaveScreenshot("paint-the-bar-red-pause.png");

    // Verify dynamic Xbox controls mode renders flat Xbox icons with zero PC keycaps
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setInputMode"]?.("xbox");
    });
    await waitForAnimationFrames(page, 2);
    await expect(
      page.locator('[data-pause-controls="true"][data-input-mode="xbox"]'),
    ).toBeVisible();
    await expect(page.locator('[data-pause-controls="true"] .bar-keycap')).toHaveCount(0);
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setInputMode"]?.(null);
    });

    // 6. Victory screen ("TOWN PAINTED RED!")
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["resetRun"]?.(false);
      dbg?.getActive()?.actions?.["setPose"]?.(0.0, 0.0, -7.2, 0.0, -0.02);
      dbg?.getActive()?.actions?.["spawnTestChaos"]?.(6);
      dbg?.invoke("setVictory");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="end"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="end-title"]')).toContainText("TOWN PAINTED RED!");
    await expect(page).toHaveScreenshot("paint-the-bar-red-victory.png");

    // 7. Clean exit back to Launcher -> Babylon canvas disposed & Excalibur launcher resumed
    await page.locator('[data-end-option="launcher"]').click();
    await waitForScene(page, "launcher");
    await page.waitForFunction(() => window.__GAME_DEBUG__?.getActive() === null, undefined, {
      timeout: 5_000,
    });
    await expect(babylonCanvas).toHaveCount(0);

    errors.assertNoErrors();
  });
});
