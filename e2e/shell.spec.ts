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

    const loadStartedAt = Date.now();
    try {
      await page.goto("/");
      await expect(page.locator("canvas")).toBeVisible();
      await svgIntercepted;
      await waitForAnimationFrames(page, 4);

      await expect(page).toHaveScreenshot("00-loading.png", {
        maxDiffPixelRatio: 0.04,
      });
    } finally {
      releaseSvg();
    }

    await waitForScene(page, "splash");
    expect(Date.now() - loadStartedAt).toBeGreaterThanOrEqual(4_800);
    errors.assertNoErrors();
  });

  test("renders Splash, Launcher navigation, and Game 2 without visual regressions", async ({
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

    // 3. Keyboard ArrowRight moves focus to Card 2 (Game 2)
    await pressKeyHeld(page, "ArrowRight");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("03-launcher-card2.png");

    // 4. Press Enter to launch focused Game 2 (independent of card layout coordinates)
    await pressKeyHeld(page, "Enter");
    await waitForScene(page, "game-two");
    await expect(page).toHaveScreenshot("04-game-two.png");

    // 5. Escape returns cleanly to Launcher
    await pressKeyHeld(page, "Escape");
    await waitForScene(page, "launcher");
    await expect(page).toHaveScreenshot("05-launcher-after-game-two.png");

    errors.assertNoErrors();
  });
});
