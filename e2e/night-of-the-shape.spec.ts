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

test.describe("Night of the Shape (3D Babylon.js)", () => {
  test("launches into main menu, stalks & slashes townspeople, switches views, pauses, wins & returns to launcher", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Select Card 5 (Night of the Shape) and launch
    await launchLauncherCard(page, 4, "night-of-the-shape");

    const babylonCanvas = page.locator(
      'canvas[data-game-runtime="babylon"][data-game-id="night-of-the-shape"]',
    );
    await expect(babylonCanvas).toBeVisible();
    const box = await babylonCanvas.boundingBox();
    expect(box?.width).toBe(1280);
    expect(box?.height).toBe(720);

    // Wait for progressive loading & all 19 compiled 3D .glb models to finish into the Babylon scene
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

    // 0. Main Menu establishing shot (with Night 1/2/3 selector verification)
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.invoke("freezeSim", true);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-menu-option="start"]')).toBeVisible();
    await expect(page.locator('[data-menu-option="character"]')).toBeVisible();
    await expect(page.locator('[data-night-picker="true"]')).toBeVisible();
    await expect(page).toHaveScreenshot("00-main-menu.png");

    // 0b. Character Select: open from Main Menu -> The Shape (left) highlighted & stepped forward
    await page.locator('[data-menu-option="character"]').click();
    await page.mouse.move(10, 10);
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["mode"] === "character-select",
      undefined,
      { timeout: 5_000 },
    );
    await expect(page.locator('[data-character-card="the-shape"]')).toHaveClass(/selected/);
    await expect(page.locator('[data-character-card="jason"]')).toBeVisible();
    await expect(page.locator('[data-character-card="ghost"]')).toBeVisible();
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("00b-character-select-shape.png");

    // 0c. Switch right to Jason (center) -> Jason steps forward, Shape steps back, foot glow moves to Jason
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.invoke("freezeSim", false);
    });
    await pressKeyHeld(page, "ArrowRight", 2);
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setCharacterPreview"]?.("jason", true);
      window.__GAME_DEBUG__?.invoke("freezeSim", true);
    });
    await expect(page.locator('[data-character-card="jason"]')).toHaveClass(/selected/);
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["previewCharacter"])).toBe(
      "jason",
    );
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("00c-character-select-jason.png");

    // 0c2. Switch right to Ghost (right) -> Ghost steps forward, Jason steps back, foot glow moves to Ghost
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.invoke("freezeSim", false);
    });
    await pressKeyHeld(page, "ArrowRight", 2);
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setCharacterPreview"]?.("ghost", true);
      window.__GAME_DEBUG__?.invoke("freezeSim", true);
    });
    await expect(page.locator('[data-character-card="ghost"]')).toHaveClass(/selected/);
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["previewCharacter"])).toBe(
      "ghost",
    );
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("00c2-character-select-ghost.png");

    // 0d. Press Enter (confirm) -> returns to Main Menu with Ghost standing in the 3D hero preview
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.invoke("freezeSim", false);
    });
    await pressKeyHeld(page, "Enter", 2);
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["mode"] === "menu",
      undefined,
      { timeout: 5_000 },
    );
    expect(
      await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["selectedCharacter"]),
    ).toBe("ghost");
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.invoke("freezeSim", true);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("00d-main-menu-ghost.png");

    // 0e. Verify Ghost first-person Hunting Knife view and Jason's Camp Machete view
    await page.locator('[data-menu-option="start"]').click();
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["clearToast"]?.();
      dbg?.getActive()?.actions?.["setPose"]?.(-3.2, -16.5, 0.14, -0.04);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("00e-ghost-first-person-hunting-knife.png");

    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["selectCharacter"]?.("jason");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("00e-jason-first-person-machete.png");

    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["selectCharacter"]?.("the-shape");
      dbg?.getActive()?.actions?.["openMainMenu"]?.();
    });
    await waitForAnimationFrames(page, 2);

    // Verify cycling Nights on the title screen (Night 1 -> Night 2 -> Night 3 Blood Moon -> Night 1)
    await page.locator('[data-night-next="true"]').click();
    await waitForAnimationFrames(page, 2);
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["nightId"])).toBe(2);
    await page.locator('[data-night-next="true"]').click();
    await waitForAnimationFrames(page, 2);
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["nightId"])).toBe(3);
    await page.locator('[data-night-next="true"]').click();
    await waitForAnimationFrames(page, 2);
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["nightId"])).toBe(1);

    // 1. Begin the Hunt -> starts in First-Person Killer view with gleaming kitchen knife
    await page.locator('[data-menu-option="start"]').click();
    const initialCam = await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["cameraMode"]);
    expect(initialCam).toBe("first-person");
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["clearToast"]?.();
      dbg?.getActive()?.actions?.["setPose"]?.(-3.2, -16.5, 0.14, -0.04);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("03-first-person-knife.png");

    // 1b. Mid-slash frame verifying knife blade & crimson slash trail follow the exact same diagonal arc
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setSlashProgress"]?.(0.36);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("03b-first-person-mid-slash.png");
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setSlashProgress"]?.(0);
    });

    // 2. Live movement & silent ambush slash verification (reset to clean spawn first)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("resetRun");
      dbg?.invoke("freezeSim", false);
    });
    const startZ = await page.evaluate(() => Number(window.__GAME_DEBUG__?.getState()?.["z"] ?? 0));
    await pressKeyHeld(page, "KeyW", 10);
    const movedZ = await page.evaluate(() => Number(window.__GAME_DEBUG__?.getState()?.["z"] ?? 0));
    expect(movedZ).toBeGreaterThan(startZ + 0.3);

    // Position behind target 0 -> verify contextual kill telegraph & slash with KeyR (actionSecondary)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["positionNearTarget"]?.(0, 1.35);
    });
    await waitForAnimationFrames(page, 2);
    await expect(page.locator('[data-contextual-prompt="true"]')).toBeVisible();
    await pressKeyHeld(page, "KeyR", 4);
    await waitForAnimationFrames(page, 14);

    const eliminatedAfterSlash = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["eliminated"] ?? 0),
    );
    expect(eliminatedAfterSlash).toBeGreaterThanOrEqual(1);
    // Live silent kill automatically enters the 3rd-person kill cam with cinematic letterbox bars
    const killCamActiveAfterSlash = await page.evaluate(
      () => window.__GAME_DEBUG__?.getState()?.["killCamActive"] === true,
    );
    expect(killCamActiveAfterSlash).toBe(true);
    await expect(page.locator('[data-kill-cam-letterbox="true"]')).toBeVisible();

    // 2b. Deterministic Rib-Lift Silent Kill Cam snapshot (Shape hoisting victim off the ground!)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("resetRun");
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["clearToast"]?.();
      dbg?.getActive()?.actions?.["setPose"]?.(-5.6, -16.8, 0, 0);
      dbg?.getActive()?.actions?.["setKillCam"]?.("rib-lift", 0.52, 0);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("02b-kill-cam-rib-lift.png");

    // 2c. Environmental Kill Cam: Parked Sedan Hood Slam (wind-up + chest stab impact keyframes)
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setKillCam"]?.("sedan-slam", 0.42, 0);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("02c-kill-cam-sedan-slam.png");
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setKillCam"]?.("sedan-slam", 0.56, 0);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("02c2-kill-cam-sedan-stab.png");

    // 2d. Environmental Kill Cam: House Interior Wall Pin (stab pin + Myers head-tilt keyframes)
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setKillCam"]?.("wall-pin", 0.34, 0);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("02d-kill-cam-wall-pin.png");
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setKillCam"]?.("wall-pin", 0.56, 0);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("02d2-kill-cam-wall-pin-tilt.png");

    // 2e. Enterable House Interior + Evil Within III (Exposed) HUD state
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["setKillCam"]?.(null);
      dbg?.invoke("teleportInsideHouse");
      dbg?.getActive()?.actions?.["setCameraMode"]?.("first-person");
      dbg?.getActive()?.actions?.["setEvilTier"]?.(3, 0.85);
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    const isIndoors = await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["isIndoors"]);
    expect(isIndoors).toBe(true);
    await expect(page).toHaveScreenshot("02e-enterable-house-interior.png");
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setEvilTier"]?.(1, 0);
    });

    // 3. Switch to Third-Person Stalker view & verify foggy street + Stalking Sense
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("resetRun");
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["clearToast"]?.();
      dbg?.getActive()?.actions?.["setCameraMode"]?.("third-person");
      dbg?.getActive()?.actions?.["setPose"]?.(-2.4, -22.5, 0.08, -0.05);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("01-third-person-street.png");

    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["positionNearTarget"]?.(0, 2.6);
      dbg?.getActive()?.actions?.["setStalking"]?.(true);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page).toHaveScreenshot("02-stalking-sense.png");

    // 4. Return to First-Person before opening Pause
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["setStalking"]?.(false);
      dbg?.getActive()?.actions?.["setCameraMode"]?.("first-person");
      dbg?.getActive()?.actions?.["setPose"]?.(-3.2, -16.5, 0.14, -0.04);
    });
    await waitForAnimationFrames(page, 3);

    // 5. Pause Overlay: Keyboard & Mouse active -> shows ONLY keyboard/mouse controls (no Xbox glyphs)
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.invoke("freezeSim", false);
    });
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["isPaused"] === true,
      undefined,
      { timeout: 5_000 },
    );
    await waitForAnimationFrames(page, 3);
    await expect(page.locator('[data-input-mode="keyboard-mouse"]')).toBeVisible();
    await expect(
      page.locator('[data-pause-controls-card="true"] img[data-xbox-glyph]'),
    ).toHaveCount(0);
    await expect(page).toHaveScreenshot("04-pause-overlay.png");

    // 5b. Switch active input to Xbox controller -> Pause shows ONLY Xbox controls (no keycaps)
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setInputMode"]?.("xbox");
    });
    await waitForAnimationFrames(page, 3);
    await expect(page.locator('[data-input-mode="xbox"]')).toBeVisible();
    await expect(page.locator('[data-pause-controls-card="true"] .shape-keycap')).toHaveCount(0);
    await expect(page).toHaveScreenshot("04b-pause-xbox.png");
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setInputMode"]?.(null);
    });

    // 6. Victory Modal ("THE NIGHT IS YOURS" + Slasher Rank & Score Breakdown)
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["triggerVictory"]?.();
    });
    await waitForAnimationFrames(page, 3);
    await expect(page.locator('[data-victory-rank="true"]')).toBeVisible();
    await expect(page.locator('[data-victory-score="true"]')).toBeVisible();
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
