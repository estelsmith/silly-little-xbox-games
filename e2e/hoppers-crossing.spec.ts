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

const PAUSE_LAUNCHER_BUTTON = { x: 780, y: 582 };

test.describe("Hopper's Crossing Visual Regression", () => {
  test("renders highway & river gameplay, Level 2 predators & Debug Panel, Pause, and Game Over", async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Select Card 3 (Hopper's Crossing) and launch
    await pressKeyHeld(page, "ArrowRight");
    await waitForAnimationFrames(page, 2);
    await pressKeyHeld(page, "ArrowRight");
    await waitForAnimationFrames(page, 2);
    await pressKeyHeld(page, "Enter");
    await waitForScene(page, "hoppers-crossing");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getActive()?.gameId === "hoppers-crossing",
      undefined,
      { timeout: 10_000 },
    );

    // 1. Deterministic Level 1 Crossing Showcase:
    //    2 filled bays, 1 golden bonus fly bay, diving turtles in surface/warning/submerged states,
    //    logs + pink Lady Frog, 5 traffic lanes, player frog perched on Safe Median with floating bonus text.
    const gameplayState = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("freezeSim", true);
      dbg.invoke("level", 1);
      dbg.invoke("godMode", true);

      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");
      actions.setBanner?.("");
      actions.setWaterScroll?.(24);
      actions.setScore?.(1860);
      actions.setTimeRemaining?.(21);
      actions.setBayState?.(0, "filled");
      actions.setBayState?.(1, "filled");
      actions.setBayState?.(3, "fly");
      actions.setTurtleDiveState?.(5, 0, "surface");
      actions.setTurtleDiveState?.(5, 1, "warning");
      actions.setTurtleDiveState?.(2, 0, "submerged");
      actions.setFrogState?.(10, 6, "up", false);
      actions.spawnFloatingText?.(640, 290, "+250 FLY!", "#fde047");
      dbg.invoke("stepFrame");

      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });

    expect(gameplayState.cursor).toBe("none");
    expect(gameplayState.state?.baysFilled).toBe(2);
    expect(gameplayState.state?.score).toBe(1860);
    expect(Number(gameplayState.state?.vehicleCount)).toBeGreaterThanOrEqual(10);
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("01-hoppers-gameplay.png");

    // 2. Level 2 (Golden Bayou) with Crocodile (open jaws), Log Snake, Bay Crocodile,
    //    Escorting Lady Frog, low critical countdown timer, and Debug Panel open
    const debugPanelState = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("level", 2);
      dbg.invoke("freezeSim", true);
      dbg.invoke("lives", 2);
      const actions = dbg.getActive()?.actions;
      actions?.setWaterScroll?.(48);
      actions?.setScore?.(4820);
      actions?.setTimeRemaining?.(4);
      actions?.setBayState?.(0, "filled");
      actions?.setBayState?.(2, "croc");
      actions?.setCrocJawsOpen?.(true);
      actions?.setFrogState?.(9, 6, "up", true);
      actions?.setBanner?.("LEVEL 2 · GOLDEN BAYOU", "#facc15");
      dbg.invoke("stepFrame");
      dbg.setPanelOpen(true);

      return {
        state: dbg.getState(),
        isPanelOpen: dbg.isPanelOpen(),
      };
    });

    expect(debugPanelState.isPanelOpen).toBe(true);
    expect(debugPanelState.state?.level).toBe(2);
    expect(debugPanelState.state?.carryingLadyFrog).toBe(true);
    expect(Number(debugPanelState.state?.predatorCount)).toBeGreaterThanOrEqual(2);
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("02-hoppers-level2-debug.png");

    await page.evaluate(() => {
      window.__GAME_DEBUG__?.setPanelOpen(false);
    });
    await waitForAnimationFrames(page, 2);

    // 3. Pause Overlay with Xbox Controls + How To Play Guide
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
    await expect(page).toHaveScreenshot("03-hoppers-pause.png");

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
    await expect(page).toHaveScreenshot("04-hoppers-gameover.png");

    // 5. Play Again resets cleanly, then Pause -> Return to Launcher cleans up
    await pressKeyHeld(page, "Enter");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.isGameOver === false,
      undefined,
      { timeout: 5_000 },
    );
    const afterRetry = await page.evaluate(() => window.__GAME_DEBUG__?.getState() ?? null);
    expect(afterRetry?.lives).toBe(3);
    expect(afterRetry?.level).toBe(1);
    expect(afterRetry?.isGameOver).toBe(false);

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
