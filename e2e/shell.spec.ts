import { expect, test } from "@playwright/test";
import {
  attachErrorCollectors,
  clickCanvasAt,
  enterLauncherFromSplash,
  pressKeyHeld,
  waitForAppReady,
} from "./helpers.ts";

// Launcher card centers for a 2-card layout on 1280x720
const CARD_2_CENTER = { x: 842, y: 402 };

test.describe("Shell: Splash, Launcher & Game Switching", () => {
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
    await page.waitForTimeout(300);
    await expect(page).toHaveScreenshot("03-launcher-card2.png");

    // 4. Click Card 2 to launch Game 2
    await clickCanvasAt(page, CARD_2_CENTER.x, CARD_2_CENTER.y);
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot("04-game-two.png");

    // 5. Escape returns cleanly to Launcher
    await pressKeyHeld(page, "Escape");
    await page.waitForTimeout(500);
    await expect(page).toHaveScreenshot("05-launcher-after-game-two.png");

    errors.assertNoErrors();
  });
});
