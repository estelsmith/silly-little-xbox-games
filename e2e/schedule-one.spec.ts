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

test.describe("Schedule I (3D Babylon.js)", () => {
  test("launches into Hyland Point, renders grow room, town mutations, smartphone, mixing, curfew night, pause, day summary, handles live controls & returns to launcher", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Select Card 8 (Schedule I, index 7 in 3-column grid) and launch
    await launchLauncherCard(page, 7, "schedule-one", 3);

    const babylonCanvas = page.locator(
      'canvas[data-game-runtime="babylon"][data-game-id="schedule-one"]',
    );
    await expect(babylonCanvas).toBeVisible();
    const box = await babylonCanvas.boundingBox();
    expect(box?.width).toBe(1280);
    expect(box?.height).toBe(720);

    // Wait for progressive loading + all 12 compiled 3D .glb models to finish loading into the Babylon scene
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
    expect(loadedModels).toBe(12);

    // 1. Title screen over Hyland Point establishing shot
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="title"]')).toBeVisible();
    await expect(page.locator('[data-title-option="0"]')).toBeVisible();
    await expect(page).toHaveScreenshot("schedule-one-title.png");

    // Start run live via Enter key on Title overlay
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.invoke("freezeSim", false);
    });
    await pressKeyHeld(page, "Enter");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["mode"] === "playing",
      undefined,
      { timeout: 5_000 },
    );

    // 2. Motel Room #1 purple LED grow room with mature plants + 8-slot hotbar + HUD
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["resetRun"]?.();
      dbg?.getActive()?.actions?.["advanceGrowth"]?.(1.0);
      dbg?.getActive()?.actions?.["setPose"]?.(-34.2, 0, -3.4, -2.52, -0.09);
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud-field="hotbar"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="zone"]')).toContainText("MOTEL ROOM #1");
    await expect(page.locator('[data-hud-field="clock"]')).toBeVisible();
    await expect(page).toHaveScreenshot("schedule-one-grow-room.png");

    // 3. Live keyboard interaction: cycle hotbar, open/close Smartphone, harvest mature bud, open/close Pause
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      // Stand right next to mature Motel Pot #1 (-38.6, -8.2) to harvest live with KeyR
      dbg?.getActive()?.actions?.["setPose"]?.(-37.8, 0, -6.9, -2.6, -0.2);
      dbg?.invoke("freezeSim", false);
    });
    await waitForAnimationFrames(page, 3);

    // Cycle hotbar right with KeyF, then back with ShiftLeft
    const slotBefore = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["selectedSlot"] ?? 0),
    );
    await pressKeyHeld(page, "KeyF");
    await waitForAnimationFrames(page, 2);
    const slotAfterRight = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["selectedSlot"] ?? 0),
    );
    expect(slotAfterRight).toBe((slotBefore + 1) % 8);

    await pressKeyHeld(page, "ShiftLeft");
    await waitForAnimationFrames(page, 2);
    const slotAfterLeft = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["selectedSlot"] ?? 0),
    );
    expect(slotAfterLeft).toBe(slotBefore);

    // Open Smartphone live with KeyQ, then close with Backspace
    await pressKeyHeld(page, "KeyQ");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["activeOverlay"] === "phone",
      undefined,
      { timeout: 5_000 },
    );
    await expect(page.locator('[data-overlay="phone"]')).toBeVisible();
    await pressKeyHeld(page, "Backspace");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["activeOverlay"] === "none",
      undefined,
      { timeout: 5_000 },
    );

    // Hold KeyR to harvest mature OG Kush Buds from Motel Pot #1 live (for Mixing Station preview!)
    await page.keyboard.down("KeyR");
    await page.waitForFunction(
      () => Number(window.__GAME_DEBUG__?.getState()?.["xp"] ?? 0) >= 15,
      undefined,
      { timeout: 5_000 },
    );
    await page.keyboard.up("KeyR");
    await waitForAnimationFrames(page, 2);

    // Open Pause live with Escape and verify paused state, then resume with Escape
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["isPaused"] === true,
      undefined,
      { timeout: 5_000 },
    );
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["mode"] === "playing",
      undefined,
      { timeout: 5_000 },
    );

    // 4. Mixing Station overlay showing live custom strain name + comedic effects preview
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setPose"]?.(-34.2, 0, -3.4, -2.52, -0.09);
      dbg?.getActive()?.actions?.["advanceGrowth"]?.(1.0);
      dbg?.getActive()?.actions?.["openMixing"]?.();
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="station"]')).toBeVisible();
    await expect(page.locator('[data-station-action="mix"]')).toBeVisible();
    await expect(page.locator(".s1-mix-preview")).toContainText("Spicy");
    await expect(page).toHaveScreenshot("schedule-one-mixing.png");

    // 5. Afternoon Hyland Point street with Motel neon & goofy egg-headed customer showing comedic 3D mutation
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["resetRun"]?.();
      dbg?.getActive()?.actions?.["setTime"]?.(870); // 2:30 PM Afternoon
      dbg
        ?.getActive()
        ?.actions?.["triggerMutation"]?.("trent-sherman", ["spicy", "glowing", "cyclopean"]);
      // Stand in Motel Courtyard looking SW across Trent (-23.5, -3.5) toward Motel neon (-27.4, -10.5)
      dbg?.getActive()?.actions?.["setPose"]?.(-20.4, 0, -1.0, -2.18, 0.05);
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud-field="clock"]')).toContainText("2:30 PM");
    await expect(page).toHaveScreenshot("schedule-one-town-mutation.png");

    // 6. Centered Smartphone Messages overlay showing light-mode SMS thread with green $ offer highlight & blue Accept pill
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["spawnDeal"]?.("trent-sherman");
      dbg?.getActive()?.actions?.["openPhone"]?.("messages");
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="phone"]')).toBeVisible();
    await expect(page.locator('[data-phone-deal-action="0"]')).toBeVisible();
    await expect(page.locator(".s1-money-hl").first()).toBeVisible();
    await expect(page).toHaveScreenshot("schedule-one-smartphone.png");

    // 7. Night Curfew after 9 PM with neon MOTEL glow, amber streetlights, Curfew +20% alert, and Police Officer + flashlight cone / cruiser beacons
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["resetRun"]?.();
      dbg?.getActive()?.actions?.["setTime"]?.(1335); // 10:15 PM Curfew Night
      dbg?.getActive()?.actions?.["triggerPolice"]?.("pursuit");
      // Frame Police Cruiser (-18, -12), Officer West (-20, -12) + flashlight cone from outside the beam, streetlights & full MOTEL neon (-27.4, -10.5)
      dbg?.getActive()?.actions?.["setPose"]?.(-14.6, 0, -2.5, -2.42, 0.03);
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud-field="phase"]')).toContainText("CURFEW");
    await expect(page.locator('[data-hud-field="police-alert"]')).toBeVisible();
    await expect(page).toHaveScreenshot("schedule-one-curfew-night.png");

    // 8. Pause overlay with Controls & Tips
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["resetRun"]?.();
      dbg?.getActive()?.actions?.["advanceGrowth"]?.(1.0);
      dbg?.getActive()?.actions?.["setPose"]?.(-34.2, 0, -3.4, -2.52, -0.09);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard");
      dbg?.getActive()?.actions?.["setPaused"]?.(true);
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="paused"]')).toBeVisible();
    await expect(page.locator('[data-pause-option="2"]')).toBeVisible();
    await expect(page).toHaveScreenshot("schedule-one-pause.png");

    // 9. End-of-Day Report overlay
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setInputMode"]?.(null);
      dbg?.getActive()?.actions?.["setPaused"]?.(false);
      dbg?.getActive()?.actions?.["triggerDaySummary"]?.();
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="day-summary"]')).toBeVisible();
    await expect(page.locator('[data-summary-action="continue"]')).toBeVisible();
    await expect(page).toHaveScreenshot("schedule-one-day-summary.png");

    // 10. Dismiss Day Summary -> Pause -> Save & Exit to Launcher -> verify Excalibur Launcher resumes cleanly
    await page.locator('[data-summary-action="continue"]').click();
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["mode"] === "playing",
      undefined,
      { timeout: 5_000 },
    );
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setPaused"]?.(true);
    });
    await waitForAnimationFrames(page, 3);
    await page.locator('[data-pause-option="2"]').click();
    await waitForScene(page, "launcher");
    await page.waitForFunction(() => window.__GAME_DEBUG__?.getActive() === null, undefined, {
      timeout: 5_000,
    });
    await expect(babylonCanvas).toHaveCount(0);

    // Verify Excalibur Launcher is responsive after returning
    await pressKeyHeld(page, "ArrowLeft");
    await waitForAnimationFrames(page, 3);

    errors.assertNoErrors();
  });
});
