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

test.describe("I'm Diggin' Your Hole (3D Babylon.js)", () => {
  test("launches into main menu, starts new game, digs, upgrades, saves/loads via pause & returns to launcher", async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Select Card 4 (I'm Diggin' Your Hole) and launch
    await launchLauncherCard(page, 3, "im-diggin-your-hole");

    const babylonCanvas = page.locator(
      'canvas[data-game-runtime="babylon"][data-game-id="im-diggin-your-hole"]',
    );
    await expect(babylonCanvas).toBeVisible();
    const box = await babylonCanvas.boundingBox();
    expect(box?.width).toBe(1280);
    expect(box?.height).toBe(720);

    // Wait for progressive loading + all 10 Wave 1 surface & starter compiled 3D .glb models to finish loading
    await page.waitForFunction(
      () => {
        const state = window.__GAME_DEBUG__?.getState();
        return state?.["loading"] === false && state["modelsReady"] === true;
      },
      undefined,
      { timeout: 30_000 },
    );
    await expect(page.locator('[data-overlay="loading"]')).toBeHidden();
    const loadedModels = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["loadedModels"] ?? 0),
    );
    expect(loadedModels).toBe(10);

    // 0. Starts cleanly on the Intro / Main Menu (with no Load Saved Game button yet)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["clearSave"]?.();
      dbg?.invoke("freezeSim", true);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-menu-option="new"]')).toBeVisible();
    await expect(page.locator('[data-menu-option="load"]')).toHaveCount(0);
    await expect(page).toHaveScreenshot("00-main-menu.png");

    // 1. Click "Start New Game" -> clean deterministic opening backyard vista (freeze immediately)
    await page.locator('[data-menu-option="new"]').click();
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["clearToast"]?.();
      dbg?.getActive()?.actions?.["setPose"]?.(-1.2, 0, -11.9, 0, -0.14);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("01-backyard-surface.png");

    // 2. Live digging verification: unfreeze over dig zone looking down and dig with left click
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["setPose"]?.(0.4, 0, 0.2, 0, -1.35);
      dbg?.invoke("freezeSim", false);
    });
    await waitForAnimationFrames(page, 3);
    // First click attempts pointer lock (latched so locking never triggers a stray dig)
    await page.mouse.click(640, 360);
    await waitForAnimationFrames(page, 2);
    await page.mouse.down({ button: "left" });
    await waitForAnimationFrames(page, 18);
    await page.mouse.up({ button: "left" });

    const dugAmount = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["totalDirtDug"] ?? 0),
    );
    expect(dugAmount).toBeGreaterThan(0);

    // 3. Underground carved shaft with warm Glow Lamps & Pneumatic Drill looking down into strata
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("resetRun");
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setTier"]?.("shovel", 2);
      dbg?.getActive()?.actions?.["carveShaft"]?.(0, 0, 16, 2.5);
      dbg?.getActive()?.actions?.["placeLampAt"]?.(1.6, -7.2, 1.2);
      dbg?.getActive()?.actions?.["placeLampAt"]?.(-1.5, -11.5, 1.1);
      dbg?.getActive()?.actions?.["setPose"]?.(0, -4.6, -1.6, 0.05, -0.78);
    });
    // Wait for lazy-loaded Tier 2 drill + glow lamp + shallow depth-band models
    await page.waitForFunction(
      () => Number(window.__GAME_DEBUG__?.getState()?.["loadedModels"] ?? 0) >= 12,
      undefined,
      { timeout: 10_000 },
    );
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("02-underground-shaft.png");

    // 4. Open Backyard Shed Shop, verify cash & buy Dynamite
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["setPose"]?.(-14.4, 0, 3.4, -1.45, -0.08);
      dbg?.getActive()?.actions?.["setCash"]?.(420);
      dbg?.invoke("openShop");
    });
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("03-shed-shop.png");

    await page.locator('[data-shop-item="dynamite"]').click();
    await waitForAnimationFrames(page, 2);
    const dynamiteAfter = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["dynamite"] ?? 0),
    );
    expect(dynamiteAfter).toBe(2);

    // 5. Close shop, open Pause -> click Save Game -> verify saved pause UI -> go to Main Menu
    await pressKeyHeld(page, "Escape");
    await waitForAnimationFrames(page, 3);
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["isPaused"] === true,
      undefined,
      { timeout: 5_000 },
    );
    await page.locator('[data-pause-option="save"]').click();
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("04-pause-saved.png");

    // Return to Game Main Menu from Pause (not directly to Launcher) and verify Load Game + save metadata appear
    await page.locator('[data-pause-option="menu"]').click();
    await waitForAnimationFrames(page, 3);
    await expect(page.locator('[data-menu-option="load"]')).toBeVisible();
    await expect(page).toHaveScreenshot("04b-main-menu-with-save.png");

    // Load Saved Game and verify progress (cash $375, dynamite 2, 2 placed lamps) is restored
    await page.locator('[data-menu-option="load"]').click();
    await waitForAnimationFrames(page, 3);
    const restoredState = await page.evaluate(() => window.__GAME_DEBUG__?.getState());
    expect(restoredState?.["mode"]).toBe("playing");
    expect(restoredState?.["cash"]).toBe(375);
    expect(restoredState?.["dynamite"]).toBe(2);
    expect(restoredState?.["placedLamps"]).toBe(2);

    // 6. Trigger Victory modal ("YOU HIT ROCK BOTTOM!")
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["triggerVictory"]?.();
    });
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("05-victory.png");

    // 7. Victory -> Main Menu -> Return to Launcher -> clean Babylon teardown & Excalibur resume
    await page.locator('[data-victory-option="menu"]').click();
    await waitForAnimationFrames(page, 3);
    await page.locator('[data-menu-option="launcher"]').click();
    await waitForScene(page, "launcher");
    await page.waitForFunction(() => window.__GAME_DEBUG__?.getActive() === null, undefined, {
      timeout: 5_000,
    });
    await expect(babylonCanvas).toHaveCount(0);

    errors.assertNoErrors();
  });
});
