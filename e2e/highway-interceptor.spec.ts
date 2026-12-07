import { expect, test } from "@playwright/test";
import {
  attachErrorCollectors,
  clickCanvasAt,
  enterLauncherFromSplash,
  pressKeyHeld,
  waitForAnimationFrames,
  waitForAppReady,
  waitForScene,
} from "./helpers.ts";

const PAUSE_LAUNCHER_BUTTON = { x: 790, y: 578 };

test.describe("Highway Interceptor Visual Regression", () => {
  test("renders coastal pursuit gameplay, Weapons Van & heavy gadgets, Debug Panel, Pause, and Game Over", async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Select Card 2 (Highway Interceptor) and launch
    await pressKeyHeld(page, "ArrowRight");
    await waitForAnimationFrames(page, 2);
    await pressKeyHeld(page, "Enter");
    await waitForScene(page, "highway-interceptor");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getActive()?.gameId === "highway-interceptor",
      undefined,
      { timeout: 10_000 },
    );

    // 1. Deterministic Coastal Pursuit Showcase:
    //    Player Interceptor with Roof Rockets, firing twin MGs, oil slick & smoke trail,
    //    enemy pursuit cars (Switcher, Enforcer, Tire Slasher, Road Lord), civilian traffic,
    //    and Weapons Van with glowing green rear docking ramp.
    const gameplayState = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("freezeSim", true);
      dbg.invoke("clearTraffic");
      dbg.invoke("speedMph", 168);
      dbg.invoke("hp", 82);

      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");
      actions.setRoadScroll?.(120);
      actions.setPlayerPos?.(562.5, 515);
      actions.setGadget?.("roof_rockets");
      actions.setCombo?.(6);
      actions.setStatusBanner?.("WEAPONS VAN APPROACHING — DOCK REAR RAMP", "#4ade80");

      actions.spawnVan?.("oil_slick", 717.5, 250);
      actions.spawnEnemy?.("switcher", 407.5, 455);
      actions.spawnEnemy?.("enforcer", 872.5, 360);
      actions.spawnEnemy?.("tire_slasher", 407.5, 230);
      actions.spawnCivilian?.("hatch_yellow", 872.5, 550);
      actions.spawnHazard?.("world_oil", 562.5, 345);
      actions.spawnHazard?.("smoke_cloud", 562.5, 610);
      actions.fireGuns?.();
      dbg.invoke("stepFrame");
      dbg.invoke("stepFrame");

      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });

    expect(gameplayState.cursor).toBe("none");
    expect(gameplayState.state?.enemyCount).toBe(3);
    expect(gameplayState.state?.civilianCount).toBe(1);
    expect(gameplayState.state?.vanActive).toBe(true);
    expect(gameplayState.state?.activeGadget).toBe("roof_rockets");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("01-highway-gameplay.png");

    // 2. Twilight Sector 3 + Low Hull + Road Lord + Roof Rocket Launch + Debug Panel
    const debugPanelState = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("clearTraffic");
      dbg.invoke("sector", 3);
      dbg.invoke("hp", 20);
      dbg.invoke("speedMph", 192);
      const actions = dbg.getActive()?.actions;
      actions?.setRoadScroll?.(200);
      actions?.setPlayerPos?.(562.5, 505);
      actions?.setGadget?.("roof_rockets");
      actions?.setStatusBanner?.("SECTOR 3 · TWILIGHT CAUSEWAY", "#c084fc");
      actions?.spawnEnemy?.("road_lord", 562.5, 210);
      actions?.spawnEnemy?.("enforcer", 717.5, 370);
      actions?.deployGadget?.();
      dbg.invoke("stepFrame");
      dbg.invoke("stepFrame");
      dbg.setPanelOpen(true);
      return {
        state: dbg.getState(),
        isPanelOpen: dbg.isPanelOpen(),
      };
    });

    expect(debugPanelState.isPanelOpen).toBe(true);
    expect(debugPanelState.state?.sector).toBe(3);
    expect(debugPanelState.state?.hp).toBe(20);
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("02-highway-debug-panel.png");

    await page.evaluate(() => {
      window.__GAME_DEBUG__?.setPanelOpen(false);
    });
    await waitForAnimationFrames(page, 2);

    // 3. Pause Overlay with Xbox + Keyboard Controls Guide
    const pauseState = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("togglePause");
      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });

    expect(pauseState.state?.isPaused).toBe(true);
    expect(pauseState.cursor).toBe("default");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("03-highway-pause.png");

    // 4. Game Over Overlay
    const gameOverState = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("triggerGameOver");
      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });

    expect(gameOverState.state?.isGameOver).toBe(true);
    expect(gameOverState.cursor).toBe("default");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("04-highway-gameover.png");

    // 5. Play Again resets HP to 100 and resumes live driving, then Pause -> Launcher cleans up
    await pressKeyHeld(page, "Enter");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.isGameOver === false,
      undefined,
      { timeout: 5_000 },
    );
    const afterRetry = await page.evaluate(() => window.__GAME_DEBUG__?.getState() ?? null);
    expect(afterRetry?.hp).toBe(100);
    expect(afterRetry?.isGameOver).toBe(false);

    // Open Pause and click Return to Launcher
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.invoke("togglePause");
    });
    await waitForAnimationFrames(page, 3);
    await clickCanvasAt(page, PAUSE_LAUNCHER_BUTTON.x, PAUSE_LAUNCHER_BUTTON.y);
    await waitForScene(page, "launcher", 5_000);
    await page.waitForFunction(() => window.__GAME_DEBUG__?.getActive() === null, undefined, {
      timeout: 5_000,
    });

    const cursorAfterReturn = await page.evaluate(
      () => document.querySelector("canvas")?.style.cursor ?? null,
    );
    expect(cursorAfterReturn).toBe("default");

    errors.assertNoErrors();
  });
});
