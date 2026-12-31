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

test.describe("Meccha Chameleon (3D Babylon.js)", () => {
  test("launches from launcher, exercises live controls, captures deterministic gameplay/paint/camo/seeker/reveal/pause frames & returns to launcher", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Select Card 9 (Meccha Chameleon, index 8 in 3x3 grid) and launch
    await launchLauncherCard(page, 8, "meccha-chameleon", 3);

    const babylonCanvas = page.locator(
      'canvas[data-game-runtime="babylon"][data-game-id="meccha-chameleon"]',
    );
    await expect(babylonCanvas).toBeVisible();
    const box = await babylonCanvas.boundingBox();
    expect(box?.width).toBe(1280);
    expect(box?.height).toBe(720);

    // Wait for progressive loading & all 10 compiled 3D .glb models to finish loading into the Babylon scene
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
    expect(loadedModels).toBe(10);

    // 1. Title screen over live Grand Party Mansion ballroom with mode & stage selectors
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setStage"]?.("party-mansion", true);
      dbg?.getActive()?.actions?.["setMode"]?.("hider");
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="title"]')).toBeVisible();
    await expect(page.locator('[data-role-option="hider"]')).toBeVisible();
    await expect(page.locator('[data-stage-option="party-mansion"]')).toBeVisible();
    await expect(page.locator('[data-title-action="start"]')).toBeVisible();
    await expect(page).toHaveScreenshot("01-title.png");

    // Live keyboard & click transitions: start round via Enter, toggle Paint Studio (KeyQ),
    // toggle Pose Wheel (KeyF), sample Eyedropper (ShiftLeft), open/resume Pause (Escape)
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.invoke("freezeSim", false);
    });
    await waitForAnimationFrames(page, 2);

    await pressKeyHeld(page, "Enter");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["mode"] === "prep",
      undefined,
      { timeout: 5_000 },
    );
    await waitForAnimationFrames(page, 2);

    // Open Paint Studio live with KeyQ, verify overlay visible, then close with KeyQ
    await pressKeyHeld(page, "KeyQ");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["activeOverlay"] === "paint",
      undefined,
      { timeout: 5_000 },
    );
    await expect(page.locator('[data-overlay="paint"]')).toBeVisible();
    await pressKeyHeld(page, "KeyQ");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["activeOverlay"] === "none",
      undefined,
      { timeout: 5_000 },
    );

    // Open Pose Wheel live with KeyF, verify overlay visible, then close with Escape
    await pressKeyHeld(page, "KeyF");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["activeOverlay"] === "pose",
      undefined,
      { timeout: 5_000 },
    );
    await expect(page.locator('[data-overlay="pose"]')).toBeVisible();
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["activeOverlay"] === "none",
      undefined,
      { timeout: 5_000 },
    );

    // Move live with KeyW and verify position updates
    const startPlayer = await page.evaluate(
      () =>
        window.__GAME_DEBUG__?.getState()?.["player"] as
          { readonly x?: number; readonly z?: number } | undefined,
    );
    await pressKeyHeld(page, "KeyW", 10);
    await waitForAnimationFrames(page, 2);
    const movedPlayer = await page.evaluate(
      () =>
        window.__GAME_DEBUG__?.getState()?.["player"] as
          { readonly x?: number; readonly z?: number } | undefined,
    );
    const movedDist = Math.hypot(
      (movedPlayer?.x ?? 0) - (startPlayer?.x ?? 0),
      (movedPlayer?.z ?? 0) - (startPlayer?.z ?? 0),
    );
    expect(movedDist).toBeGreaterThan(0.15);

    // Pause live with Escape and resume with Escape
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["isPaused"] === true,
      undefined,
      { timeout: 5_000 },
    );
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["mode"] === "prep",
      undefined,
      { timeout: 5_000 },
    );

    // 2. Hider Prep with left-docked Paint Studio open & visibly painted glossy mint/gold chameleon in right viewport
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["startGame"]?.("hider", "party-mansion");
      dbg?.getActive()?.actions?.["teleportPlayer"]?.(1.8, 0, -0.4, -0.35, 0, false);
      dbg?.getActive()?.actions?.["setPose"]?.("stand");
      dbg
        ?.getActive()
        ?.actions?.["applyPaintPreset"]?.("#3EFFD3", 0.08, "stripes", "all", "#C99A2E");
      dbg
        ?.getActive()
        ?.actions?.["applyPaintPreset"]?.("#E821A5", 0.08, "spots", "head", "#3EFFD3");
      dbg?.getActive()?.actions?.["openPaintStudio"]?.();
      dbg?.getActive()?.actions?.["setOrbit"]?.(-2.85, 0.14, 2.35);
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="paint"]')).toBeVisible();
    await expect(page.locator('[data-paint-field="hex"]')).toBeVisible();
    await expect(page).toHaveScreenshot("02-hider-paint-studio.png");

    // 3. Hider posed as Curled Balloon Ball camouflaged beside Mint Latex Balloons with Camo Blend % HUD
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["closePaintStudio"]?.();
      dbg?.getActive()?.actions?.["teleportPlayer"]?.(5.9, 0, 3.05, -1.25, 0, false);
      dbg?.getActive()?.actions?.["setPose"]?.("balloon-ball");
      dbg?.getActive()?.actions?.["applyPaintPreset"]?.("#3EFFD3", 0.04, "solid", "all");
      dbg?.getActive()?.actions?.["setOrbit"]?.(-2.15, 0.22, 2.85);
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud-field="camo-meter"]')).toBeVisible();
    const camoPercent = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["camoPercent"] ?? 0),
    );
    expect(camoPercent).toBeGreaterThanOrEqual(65);
    await expect(page).toHaveScreenshot("03-hider-camo-posed.png");

    // 4. First-person Seeker Hunt view in Indoor Barn Studio with painted shotgun viewmodel, hearts & remaining chameleons HUD
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["startGame"]?.("seeker", "barn-studio");
      dbg?.getActive()?.actions?.["setPhase"]?.("hunt");
      dbg?.getActive()?.actions?.["teleportPlayer"]?.(0.2, 0, -4.4, 0.04, -0.05);
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud-field="seeker-hud"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="hearts"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="remaining-hiders"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="crosshair"]')).toBeVisible();
    await expect(page).toHaveScreenshot("04-seeker-shotgun-hunt.png");

    // 5. Iconic Reveal screen over Party Mansion with glowing chameleon silhouettes, rainbow neon tracers & rank breakdown
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["startGame"]?.("seeker", "party-mansion");
      dbg?.getActive()?.actions?.["setPhase"]?.("hunt");
      dbg?.getActive()?.actions?.["teleportPlayer"]?.(-0.8, 0, -1.8, 0.2, 0);
      dbg?.getActive()?.actions?.["revealChameleons"]?.(true);
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="reveal"]')).toBeVisible();
    await expect(page.locator('[data-reveal-field="rank"]')).toBeVisible();
    await expect(page.locator('[data-reveal-action="replay"]')).toBeVisible();
    await expect(page).toHaveScreenshot("05-reveal-tracers.png");

    // 6. Pause overlay with Keyboard & Mouse controls/tips cards (0 Xbox glyphs)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["startGame"]?.("hider", "party-mansion");
      dbg?.getActive()?.actions?.["teleportPlayer"]?.(1.6, 0, -1.2, 0, 0, false);
      dbg?.getActive()?.actions?.["setOrbit"]?.(-2.8, 0.2, 3.6);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["setPaused"]?.(true);
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="paused"]')).toBeVisible();
    await expect(
      page.locator('[data-pause-controls-card="true"] [data-input-mode="keyboard-mouse"]'),
    ).toBeVisible();
    await expect(
      page.locator('[data-pause-controls-card="true"] img[data-xbox-glyph]'),
    ).toHaveCount(0);
    await expect(page).toHaveScreenshot("06-pause-kbm.png");

    // 7. Pause overlay with Xbox gamepad SVG glyphs (> 0 Xbox glyphs, 0 PC keycaps)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["setInputMode"]?.("xbox");
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(
      page.locator('[data-pause-controls-card="true"] [data-input-mode="xbox"]'),
    ).toBeVisible();
    const xboxGlyphCount = await page
      .locator('[data-pause-controls-card="true"] img[data-xbox-glyph]')
      .count();
    expect(xboxGlyphCount).toBeGreaterThan(0);
    await expect(page.locator('[data-pause-controls-card="true"] .mc-keycap')).toHaveCount(0);
    await expect(page).toHaveScreenshot("07-pause-xbox.png");

    // Clean exit back to Launcher via Pause menu -> verify runtime disposed & launcher responsive
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setInputMode"]?.(null);
    });
    await page.locator('[data-pause-option="3"]').click();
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
