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
  test("launches into biker bar menu, switches scenarios (Disco & Prison), renders calm vista & multi-level brawl chaos, handles live combat & Prison yellow-line riot, pauses, wins & returns to launcher", async ({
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

    // Wait for progressive loading overlay to finish and active-level (Biker Bar) compiled 3D .glb models to mount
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
    expect(loadedModels).toBe(19);

    // 1. Title / Main Menu overlay over the live calm Biker Bar with 3-card Scenario Selector strip
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["resetRun"]?.(true);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="menu"]')).toBeVisible();
    await expect(page.locator('[data-menu-option="start"]')).toBeVisible();
    await expect(page.locator('[data-level-selector="true"]')).toBeVisible();
    await expect(page.locator('[data-level-card="biker-bar"]')).toHaveClass(/\bselected\b/);
    await expect(page).toHaveScreenshot("paint-the-bar-red-title.png");

    // 2. Main Menu live scenario switching: click THE DISCO card -> capture Disco Menu -> cycle to Prison & back
    await page.locator('[data-level-card="disco"]').click();
    await page.waitForFunction(
      () => {
        const state = window.__GAME_DEBUG__?.getState();
        return state?.["levelId"] === "disco" && state["modelsReady"] === true;
      },
      undefined,
      { timeout: 15_000 },
    );
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-level-card="disco"]')).toHaveClass(/\bselected\b/);
    await expect(page.locator('[data-hud-field="menu-eyebrow"]')).toContainText("STUDIO '78 DISCO");
    await expect(page).toHaveScreenshot("paint-the-bar-red-disco-menu.png");

    // Cycle right via keyboard to THE PRISON, then wrap back to BIKER BAR
    await pressKeyHeld(page, "ArrowRight");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["levelId"] === "prison",
      undefined,
      { timeout: 5_000 },
    );
    await expect(page.locator('[data-level-card="prison"]')).toHaveClass(/\bselected\b/);
    await expect(page.locator('[data-hud-field="menu-eyebrow"]')).toContainText(
      "CELLBLOCK 94 PRISON",
    );

    await pressKeyHeld(page, "ArrowRight");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["levelId"] === "biker-bar",
      undefined,
      { timeout: 5_000 },
    );
    await expect(page.locator('[data-level-card="biker-bar"]')).toHaveClass(/\bselected\b/);

    // 3. Calm Bar first-person establishing vista (rafters, island bar, pool tables, stage, mezzanine, patrons, voxel fists)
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
    await expect(page.locator('[data-rage-tier="shockwave"]')).toBeVisible();
    await expect(page.locator('[data-rage-tier="berserk"]')).toBeVisible();
    await expect(page.locator('[data-rage-tier="smite"]')).toBeVisible();
    // Verify top-center lock prompt never overlaps bottom-right action hints
    const lockBox = await page.locator(".bar-lock-prompt").boundingBox();
    const hintsBox = await page.locator(".bar-action-hints").boundingBox();
    if (lockBox && hintsBox) {
      const overlaps =
        lockBox.x < hintsBox.x + hintsBox.width &&
        lockBox.x + lockBox.width > hintsBox.x &&
        lockBox.y < hintsBox.y + hintsBox.height &&
        lockBox.y + lockBox.height > hintsBox.y;
      expect(overlaps).toBe(false);
    }
    await expect(page).toHaveScreenshot("paint-the-bar-red-calm-bar.png");

    // 4. Mid-brawl chaos on Biker Bar: Moose Machete mid-swing, KO'd patrons, flying crimson blood voxels & floor/wall splatters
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

    // 5. First-person mid-brawl in THE DISCO: Gold Pimp Cane, LED dance floor, afro dancers, disco ball, emerald ceiling neon & crimson voxels
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["selectLevel"]?.("disco", false);
      dbg?.getActive()?.actions?.["setPose"]?.(-1.8, 0.0, -6.2, 0.22, 0.06);
      dbg?.getActive()?.actions?.["equipWeapon"]?.("pimp-cane");
      dbg?.getActive()?.actions?.["spawnTestChaos"]?.(5);
      dbg?.getActive()?.actions?.["triggerSwing"]?.(true);
      dbg?.getActive()?.actions?.["setSwingProgress"]?.(0.35);
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["modelsReady"] === true,
      undefined,
      { timeout: 15_000 },
    );
    await waitForAnimationFrames(page, 4);

    const discoState = await page.evaluate(() => window.__GAME_DEBUG__?.getState());
    expect(discoState?.["levelId"]).toBe("disco");
    expect(discoState?.["brawlActive"]).toBe(true);
    expect(Number(discoState?.["koCount"] ?? 0)).toBeGreaterThanOrEqual(4);
    expect(Number(discoState?.["activeBloodVoxels"] ?? 0)).toBeGreaterThan(0);
    await expect(page).toHaveScreenshot("paint-the-bar-red-disco-brawl.png");

    // 6. First-person riot inside THE PRISON: ochre-yellow walls, sage cafeteria floor + steel tables, yellow restricted line, steel catwalk + cellblock bars, inmates & guards
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["selectLevel"]?.("prison", false);
      dbg?.getActive()?.actions?.["setPose"]?.(4.4, 0.0, -8.2, -0.34, 0.0);
      dbg?.getActive()?.actions?.["equipWeapon"]?.("police-baton");
      dbg?.getActive()?.actions?.["spawnTestChaos"]?.(4);
      dbg?.getActive()?.actions?.["triggerSwing"]?.(true);
      dbg?.getActive()?.actions?.["setSwingProgress"]?.(0.34);
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["modelsReady"] === true,
      undefined,
      { timeout: 15_000 },
    );
    await waitForAnimationFrames(page, 4);

    const prisonState = await page.evaluate(() => window.__GAME_DEBUG__?.getState());
    expect(prisonState?.["levelId"]).toBe("prison");
    expect(prisonState?.["brawlActive"]).toBe(true);
    expect(Number(prisonState?.["koCount"] ?? 0)).toBeGreaterThanOrEqual(4);
    expect(Number(prisonState?.["activeBloodVoxels"] ?? 0)).toBeGreaterThan(0);
    await expect(page).toHaveScreenshot("paint-the-bar-red-prison-cafeteria.png");

    // 7. Live Prison restricted yellow-line riot trigger + Biker Bar movement & front-kick brawl verification
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["selectLevel"]?.("prison", false);
      dbg?.getActive()?.actions?.["setPose"]?.(8.8, 0.0, -1.0, Math.PI / 2, -0.02);
      dbg?.invoke("freezeSim", false);
    });
    await waitForAnimationFrames(page, 2);
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["brawlActive"])).toBe(
      false,
    );
    await pressKeyHeld(page, "KeyW", 16);
    await waitForAnimationFrames(page, 4);
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["brawlActive"])).toBe(
      true,
    );

    // Live movement & front-kick brawl trigger on Biker Bar
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["selectLevel"]?.("biker-bar", false);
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

    // 8. Pause screen with controls card (verify KBM-only then Xbox-only input switching)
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
    await expect(page.locator('[data-pause-control="audio-mute"]')).toBeVisible();
    await expect(page.locator('[data-pause-control="look-sensitivity"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="audio-mute-status"]')).toHaveText("ON");
    await expect(page).toHaveScreenshot("paint-the-bar-red-pause.png");

    // Verify Pause Audio Mute toggle flips audioMuted cleanly and restores ON
    await page.locator('[data-pause-control="audio-mute"]').click();
    await waitForAnimationFrames(page, 2);
    await expect(page.locator('[data-hud-field="audio-mute-status"]')).toHaveText("MUTED");
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["audioMuted"])).toBe(true);
    await page.locator('[data-pause-control="audio-mute"]').click();
    await waitForAnimationFrames(page, 2);
    await expect(page.locator('[data-hud-field="audio-mute-status"]')).toHaveText("ON");
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["audioMuted"])).toBe(
      false,
    );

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

    // 9. Victory screen ("TOWN PAINTED RED!")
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

    // 10. Clean exit back to Launcher -> Babylon canvas disposed & Excalibur launcher resumed
    await page.locator('[data-end-option="launcher"]').click();
    await waitForScene(page, "launcher");
    await page.waitForFunction(() => window.__GAME_DEBUG__?.getActive() === null, undefined, {
      timeout: 5_000,
    });
    await expect(babylonCanvas).toHaveCount(0);

    errors.assertNoErrors();
  });
});
