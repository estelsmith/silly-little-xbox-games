import { expect, test } from "@playwright/test";
import {
  attachErrorCollectors,
  enterLauncherFromSplash,
  pressKeyHeld,
  waitForAnimationFrames,
  waitForAppReady,
  waitForScene,
} from "./helpers.ts";

test.describe("Shell: Splash, Launcher & Game Switching", () => {
  test("renders Xbox loading screen before entering Splash", async ({ page }) => {
    const errors = attachErrorCollectors(page);
    let releaseSvg: () => void = () => {};
    let notifyIntercepted: () => void = () => {};
    const svgIntercepted = new Promise<void>((resolve) => {
      notifyIntercepted = resolve;
    });
    const svgHold = new Promise<void>((resolve) => {
      releaseSvg = resolve;
    });

    await page.route("**/*.svg", async (route) => {
      notifyIntercepted();
      await svgHold;
      await route.continue();
    });

    let releaseAt: number;
    try {
      await page.goto("/");
      await expect(page.locator("canvas")).toBeVisible();
      await svgIntercepted;
      await waitForAnimationFrames(page, 4);

      await expect(page).toHaveScreenshot("00-loading.png", {
        maxDiffPixelRatio: 0.04,
      });
    } finally {
      releaseAt = Date.now();
      releaseSvg();
    }

    await waitForScene(page, "splash");
    expect(Date.now() - releaseAt).toBeLessThan(1_500);
    errors.assertNoErrors();
  });

  test("renders Splash, Launcher navigation, and Highway Interceptor launch without visual regressions", async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);

    // 1. Splash screen (allow small tolerance for button pulse animation)
    await expect(page).toHaveScreenshot("01-splash.png", {
      maxDiffPixelRatio: 0.03,
    });

    // 2. Launcher with Card 1 (Riff & Reload) focused
    await enterLauncherFromSplash(page);
    await expect(page).toHaveScreenshot("02-launcher-card1.png");

    // 3. Keyboard ArrowRight moves focus to Card 2 (Highway Interceptor)
    await pressKeyHeld(page, "ArrowRight");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("03-launcher-card2.png");

    // 4. Press Enter to launch focused Card 2 (Highway Interceptor)
    await pressKeyHeld(page, "Enter");
    await waitForScene(page, "highway-interceptor");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getActive()?.gameId === "highway-interceptor",
      undefined,
      { timeout: 10_000 },
    );

    // Freeze at deterministic initial scroll so shell screenshot is rock-solid
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.invoke("clearTraffic");
      dbg?.getActive()?.actions?.setRoadScroll?.(0);
      dbg?.getActive()?.actions?.setPlayerPos?.(562.5, 540);
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("04-highway-interceptor.png");

    // 5. Escape opens Pause -> ArrowRight + Enter returns cleanly to Launcher
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.isPaused === true,
      undefined,
      { timeout: 5_000 },
    );
    await pressKeyHeld(page, "ArrowRight");
    await waitForAnimationFrames(page, 2);
    await pressKeyHeld(page, "Enter");
    await waitForScene(page, "launcher");
    await expect(page).toHaveScreenshot("05-launcher-after-highway.png");

    errors.assertNoErrors();
  });
});
