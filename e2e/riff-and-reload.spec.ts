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

const PAUSE_LAUNCHER_BUTTON = { x: 780, y: 442 };

test.describe("Riff & Reload Visual Regression", () => {
  test("renders deterministic gameplay, HUD states, debug panel, Pause, and Game Over", async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Launch Riff & Reload (Card 1 is focused by default)
    await pressKeyHeld(page, "Enter");
    await waitForScene(page, "riff-and-reload");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getActive()?.gameId === "riff-and-reload",
      undefined,
      { timeout: 10_000 },
    );

    // 1. Deterministic gameplay state with all 4 enemy archetypes + aim line + recoil bloom
    const gameplaySnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("freezeSim", true);
      dbg.invoke("clearEnemies");

      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");
      actions.setPlayerPos?.(640, 360);
      actions.setAimTarget?.(920, 300);
      dbg.invoke("recoil", 0.5);
      actions.spawnEnemy?.("rusher", 850, 220);
      actions.spawnEnemy?.("shooter", 900, 420);
      actions.spawnEnemy?.("spreader", 420, 240);
      actions.spawnEnemy?.("brute", 400, 460);

      dbg.invoke("stepFrame");
      dbg.invoke("stepFrame");

      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });

    expect(gameplaySnapshot.cursor).toBe("none");
    expect(gameplaySnapshot.state?.enemyCount).toBe(4);
    expect(gameplaySnapshot.state?.hp).toBe(100);
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("01-riff-gameplay.png");

    // 2. Low HP, 1 grenade, Wave 5, and PC Debug Panel open
    const debugPanelSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("hp", 15);
      dbg.invoke("grenades", 1);
      dbg.invoke("wave", 5);
      dbg.invoke("stepFrame");
      dbg.invoke("stepFrame");
      dbg.setPanelOpen(true);
      return {
        state: dbg.getState(),
        isPanelOpen: dbg.isPanelOpen(),
      };
    });

    expect(debugPanelSnapshot.isPanelOpen).toBe(true);
    expect(debugPanelSnapshot.state?.hp).toBe(15);
    expect(debugPanelSnapshot.state?.grenades).toBe(1);
    expect(debugPanelSnapshot.state?.wave).toBe(5);
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("02-riff-debug-panel.png");

    await page.evaluate(() => {
      window.__GAME_DEBUG__?.setPanelOpen(false);
    });
    await waitForAnimationFrames(page, 2);

    // 3. Pause Overlay
    const pauseSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("togglePause");
      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });

    expect(pauseSnapshot.state?.isPaused).toBe(true);
    expect(pauseSnapshot.cursor).toBe("default");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("03-riff-pause.png");

    // 4. Game Over Overlay
    const gameOverSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("triggerGameOver");
      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });

    expect(gameOverSnapshot.state?.isGameOver).toBe(true);
    expect(gameOverSnapshot.cursor).toBe("default");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("04-riff-gameover.png");

    // 5. Retry resets HP to 100, then Pause -> Launcher cleans up debug handle & cursor
    await pressKeyHeld(page, "Enter");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.isGameOver === false,
      undefined,
      { timeout: 5_000 },
    );
    const afterRetry = await page.evaluate(() => window.__GAME_DEBUG__?.getState() ?? null);
    expect(afterRetry?.isGameOver).toBe(false);
    expect(afterRetry?.hp).toBe(100);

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
