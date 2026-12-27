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

test.describe("Hellbreaker (3D Babylon.js)", () => {
  test("launches from launcher, exercises live controls, captures 6 deterministic frames, verifies victory & returns to launcher", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Select Card 15 (Hellbreaker, index 14 in 3-column scrollable launcher grid) and launch
    await launchLauncherCard(page, 14, "hellbreaker", 3);

    const babylonCanvas = page.locator(
      'canvas[data-game-runtime="babylon"][data-game-id="hellbreaker"]',
    );
    await expect(babylonCanvas).toBeVisible();
    const box = await babylonCanvas.boundingBox();
    expect(box?.width).toBe(1280);
    expect(box?.height).toBe(720);

    const activeLights = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["activeLights"] ?? 99),
    );
    expect(activeLights).toBeLessThanOrEqual(4);

    // 1. Title screen: live 3D Sentinel Courtyard diorama behind HELLBREAKER forged-ember title overlay
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["resetVisualPhase"]?.();
      actions?.["clearBannerAndToast"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="title"]')).toBeVisible();
    await expect(page).toHaveScreenshot("01-title.png");

    // Live keyboard flow: unfreeze, press Enter to start, move with KeyW, pause & resume with Escape
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.invoke("freezeSim", false);
    });
    await waitForAnimationFrames(page, 2);

    await pressKeyHeld(page, "Enter");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["mode"] === "playing",
      undefined,
      { timeout: 5_000 },
    );
    await waitForAnimationFrames(page, 2);

    const startPos = await page.evaluate(
      () =>
        window.__GAME_DEBUG__?.getState()?.["playerPos"] as
          { readonly x?: number; readonly z?: number } | undefined,
    );
    await pressKeyHeld(page, "KeyW", 12);
    await waitForAnimationFrames(page, 2);
    const movedPos = await page.evaluate(
      () =>
        window.__GAME_DEBUG__?.getState()?.["playerPos"] as
          { readonly x?: number; readonly z?: number } | undefined,
    );
    const movedDist = Math.hypot(
      (movedPos?.x ?? 0) - (startPos?.x ?? 0),
      (movedPos?.z ?? 0) - (startPos?.z ?? 0),
    );
    expect(movedDist).toBeGreaterThan(0.2);

    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["mode"] === "paused",
      undefined,
      { timeout: 5_000 },
    );
    await expect(page.locator('[data-overlay="paused"]')).toBeVisible();
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["mode"] === "playing",
      undefined,
      { timeout: 5_000 },
    );

    // 2. Active FPS combat courtyard with dual-hand Shield Saw + Combat Shotgun, Imp Stalker & Armored Hell Knight
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["spawnCombatShowcase"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud="playing"]')).toBeVisible();
    await expect(page.locator('[data-shield-teeth="true"]')).toHaveAttribute(
      "data-retracted",
      "false",
    );
    await expect(page).toHaveScreenshot("02-combat-courtyard.png");

    // 3. Shield Saw raised blocking/parrying a glowing Green Hell Surge orb with emerald parry flash/ring & HUD feedback
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["spawnCombatShowcase"]?.();
      actions?.["spawnIncomingParryOrb"]?.();
      actions?.["triggerParryShowcase"]?.();
      actions?.["resetVisualPhase"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-portrait-mood="parry"]')).toBeVisible();
    await expect(page).toHaveScreenshot("03-shield-parry-surge.png");

    // 4. Spinning Shield Saw thrown/embedded into Armored Hell Knight with retracted saw-teeth on bottom-left Shield Dial
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["startRun"]?.();
      actions?.["clearEnemiesAndProjectiles"]?.();
      actions?.["setPlayerPose"]?.(0, 0, 9.5, Math.PI, -0.02);
      actions?.["setPlayerVitals"]?.(92, 30, 12, 150);
      actions?.["spawnEnemy"]?.("hell-knight", 0, 1.5, "advance");
      actions?.["spawnEnemy"]?.("imp-stalker", -4.4, -2.0, "advance");
      actions?.["clearBannerAndToast"]?.();
      actions?.["triggerShieldThrow"]?.();
      actions?.["resetVisualPhase"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-shield-teeth="true"]')).toHaveAttribute(
      "data-retracted",
      "true",
    );
    await expect(page).toHaveScreenshot("04-shield-throw-stun.png");

    // 5. Forged-ember Pause menu & Controls Guide in KBM mode
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["spawnCombatShowcase"]?.();
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["setPaused"]?.(true);
      actions?.["setControlsGuideOpen"]?.(true);
      actions?.["resetVisualPhase"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="paused"]')).toBeVisible();
    await expect(page.locator('[data-panel="controls"]')).toBeVisible();
    await expect(page.locator('[data-panel="controls"] img[data-xbox-glyph]')).toHaveCount(0);
    const kbmKeycapCount = await page.locator('[data-panel="controls"] .hb-keycap').count();
    expect(kbmKeycapCount).toBeGreaterThan(0);
    await expect(page).toHaveScreenshot("05-pause-kbm.png");

    // 6. Forged-ember Pause menu & Controls Guide with authentic Xbox glyphs
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["setInputMode"]?.("gamepad");
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    const xboxGlyphCount = await page
      .locator('[data-panel="controls"] img[data-xbox-glyph]')
      .count();
    expect(xboxGlyphCount).toBeGreaterThan(0);
    await expect(page.locator('[data-panel="controls"] .hb-keycap')).toHaveCount(0);
    await expect(page).toHaveScreenshot("06-pause-xbox.png");

    // Verify Victory overlay & clean Return to Launcher -> Babylon canvas disposed & launcher resumes
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      actions?.["setInputMode"]?.(null);
      actions?.["setPaused"]?.(false);
      actions?.["forceVictory"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="victory"]')).toBeVisible();

    await page.locator('[data-overlay="victory"] button:has-text("RETURN TO LAUNCHER")').click();
    await waitForScene(page, "launcher");
    await page.waitForFunction(() => window.__GAME_DEBUG__?.getActive() === null, undefined, {
      timeout: 5_000,
    });
    await expect(babylonCanvas).toHaveCount(0);

    // Verify Excalibur Launcher stays responsive after returning
    await pressKeyHeld(page, "ArrowLeft");
    await waitForAnimationFrames(page, 3);

    errors.assertNoErrors();
  });
});
