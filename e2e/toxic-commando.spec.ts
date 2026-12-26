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

test.describe("Toxic Commando (3D Babylon.js)", () => {
  test("launches from launcher, exercises live controls, captures deterministic 3D/HUD/pause/victory frames & returns to launcher", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Select Card 10 (Toxic Commando, index 9 in 3-column scrollable grid) and launch
    await launchLauncherCard(page, 9, "toxic-commando", 3);

    const babylonCanvas = page.locator(
      'canvas[data-game-runtime="babylon"][data-game-id="toxic-commando"]',
    );
    await expect(babylonCanvas).toBeVisible();
    const box = await babylonCanvas.boundingBox();
    expect(box?.width).toBe(1280);
    expect(box?.height).toBe(720);

    // Wait for progressive startup (textures, geometry, 18 compiled 3D .glb models & shader warmup) to finish
    await page.waitForFunction(
      () => {
        const state = window.__GAME_DEBUG__?.getState();
        return state?.["loading"] === false && state["modelsReady"] === true;
      },
      undefined,
      { timeout: 25_000 },
    );

    const initialMetrics = await page.evaluate(() => {
      const state = window.__GAME_DEBUG__?.getState();
      return {
        loading: Boolean(state?.["loading"]),
        loadedModels: Number(state?.["loadedModels"] ?? 0),
        totalModels: Number(state?.["totalModels"] ?? 0),
        activeLights: Number(state?.["activeLights"] ?? 99),
      };
    });
    expect(initialMetrics.loading).toBe(false);
    expect(initialMetrics.loadedModels).toBe(18);
    expect(initialMetrics.totalModels).toBe(18);
    expect(initialMetrics.activeLights).toBeLessThanOrEqual(4);
    await expect(page.locator('[data-overlay="loading"]')).toBeHidden();

    // 1. Title overlay with 4 Commando classes over dramatic Outpost & Maverick 4x4 twilight vista
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["selectClass"]?.("strike");
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="title"]')).toBeVisible();
    await expect(page.locator('[data-class-option="strike"]')).toBeVisible();
    await expect(page.locator('[data-class-option="operator"]')).toBeVisible();
    await expect(page.locator('[data-class-option="medic"]')).toBeVisible();
    await expect(page.locator('[data-class-option="defender"]')).toBeVisible();
    await expect(page.locator('[data-title-action="start"]')).toHaveCount(0);
    await expect(page.locator('[data-title-action="launcher"]')).toHaveCount(0);
    await expect(page).toHaveScreenshot("title-squad.png");

    // Live keyboard transitions: switch class -> deploy -> move -> cycle weapon -> pause/resume
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["setInputMode"]?.(null);
      dbg?.invoke("godMode", true);
      dbg?.invoke("freezeSim", false);
    });
    await waitForAnimationFrames(page, 2);

    // Switch directly from Strike -> Operator with ArrowRight (ArrowDown stays locked on class picker)
    await pressKeyHeld(page, "ArrowDown");
    await waitForAnimationFrames(page, 2);
    await pressKeyHeld(page, "ArrowRight");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["classId"] === "operator",
      undefined,
      { timeout: 5_000 },
    );

    // Start mission live via Enter
    await pressKeyHeld(page, "Enter");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["mode"] === "playing",
      undefined,
      { timeout: 5_000 },
    );
    await waitForAnimationFrames(page, 2);

    // Walk forward live with KeyW and verify player position updates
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
    expect(movedDist).toBeGreaterThan(0.2);

    // Cycle weapon live with KeyQ (M4-Tactical AR -> Trench Holo Shotgun)
    await pressKeyHeld(page, "KeyQ");
    await page.waitForFunction(() => {
      const player = window.__GAME_DEBUG__?.getState()?.["player"] as
        { readonly activeWeapon?: string } | undefined;
      return player?.activeWeapon === "holo-shotgun";
    });

    // Trigger Operator Drone class skill live with KeyF
    await pressKeyHeld(page, "KeyF");
    await waitForAnimationFrames(page, 2);

    // Pause live with Escape and resume with Escape
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["isPaused"] === true,
      undefined,
      { timeout: 5_000 },
    );
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["isPaused"] === false,
      undefined,
      { timeout: 5_000 },
    );

    // 2. On-foot FPS viewmodel (M4-Tactical AR) + glowing-eyed zombie horde + live blood spatter/decals + Sludge Nest #1 + HUD
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("godMode", false);
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["startGame"]?.("strike");
      dbg?.getActive()?.actions?.["setPlayerPose"]?.(-14, -33, -0.38, 0.03);
      dbg?.getActive()?.actions?.["spawnHorde"]?.(-17.5, -24.5, 8);
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      // Fire one deterministic close-range blast at the right-side zombie, then step 0.14s so muzzle flash clears while blood spray & ground gore pool bloom cleanly
      dbg?.getActive()?.actions?.["setWeapon"]?.("holo-shotgun");
      dbg?.getActive()?.actions?.["setPlayerPose"]?.(-14, -33, -0.02, 0.05);
      dbg?.getActive()?.actions?.["fireShot"]?.();
      dbg?.getActive()?.actions?.["stepFrame"]?.(0.07);
      dbg?.getActive()?.actions?.["stepFrame"]?.(0.07);
      dbg?.getActive()?.actions?.["setWeapon"]?.("assault-rifle");
      dbg?.getActive()?.actions?.["setPlayerPose"]?.(-14, -33, -0.38, 0.03);
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud-root="playing"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="objective"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="vitals"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="weapons"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="crosshair"]')).toBeVisible();
    await expect(page).toHaveScreenshot("fps-horde-combat.png");

    // 3. 3rd-person Maverick 4x4 in glossy black mud pulling taut steel winch cable + vehicle HUD
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["startGame"]?.("operator");
      dbg?.getActive()?.actions?.["setVehiclePose"]?.(-6.5, -13, 0.36, 3.2);
      dbg?.getActive()?.actions?.["enterVehicle"]?.();
      dbg?.getActive()?.actions?.["triggerWinch"]?.("pylon-marsh-cn");
      dbg?.getActive()?.actions?.["spawnHorde"]?.(-1, -4, 5);
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud-field="vehicle-hud"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="mud-badge"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="winch-pill"]')).toBeVisible();
    const vehicleState = await page.evaluate(
      () =>
        window.__GAME_DEBUG__?.getState()?.["vehicle"] as
          { readonly inMud?: boolean; readonly winchActive?: boolean } | undefined,
    );
    expect(vehicleState?.inMud).toBe(true);
    expect(vehicleState?.winchActive).toBe(true);
    await expect(page).toHaveScreenshot("maverick-mud-winch.png");

    // 4. Slob Abomination Boss with glowing crimson pustules + Boss HP bar + Operator Drone + Holo Shotgun
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["startGame"]?.("operator");
      dbg?.getActive()?.actions?.["setWeapon"]?.("holo-shotgun");
      dbg?.getActive()?.actions?.["spawnBoss"]?.(0, 70);
      dbg?.getActive()?.actions?.["setPlayerPose"]?.(0, 58, 0, -0.06);
      dbg?.getActive()?.actions?.["triggerSkill"]?.();
      dbg?.getActive()?.actions?.["spawnHorde"]?.(-7, 65, 3);
      dbg?.getActive()?.actions?.["spawnHorde"]?.(7, 65, 3);
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-hud-field="boss-bar"]')).toBeVisible();
    const bossLightsState = await page.evaluate(() => {
      const state = window.__GAME_DEBUG__?.getState();
      return {
        bossVisible: Boolean(state?.["bossVisible"]),
        activeLights: Number(state?.["activeLights"] ?? 99),
      };
    });
    expect(bossLightsState.bossVisible).toBe(true);
    expect(bossLightsState.activeLights).toBeLessThanOrEqual(4);
    await expect(page).toHaveScreenshot("slob-boss-fight.png");

    // 5. Pause overlay in Keyboard & Mouse glyph mode (0 Xbox glyphs, >0 PC keycaps)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["openPause"]?.();
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="paused"]')).toBeVisible();
    await expect(
      page.locator('[data-pause-controls-card="true"] [data-input-mode="keyboard-mouse"]'),
    ).toBeVisible();
    await expect(
      page.locator('[data-pause-controls-card="true"] img[data-xbox-glyph]'),
    ).toHaveCount(0);
    const kbmKeycapCount = await page
      .locator('[data-pause-controls-card="true"] [data-keycap="true"]')
      .count();
    expect(kbmKeycapCount).toBeGreaterThan(0);
    await expect(page).toHaveScreenshot("pause-kbm.png");

    // 6. Pause overlay in Xbox controller glyph mode (>0 Xbox glyphs, 0 PC keycaps)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["setInputMode"]?.("xbox");
    });
    await waitForAnimationFrames(page, 4);
    await expect(
      page.locator('[data-pause-controls-card="true"] [data-input-mode="xbox"]'),
    ).toBeVisible();
    const xboxGlyphCount = await page
      .locator('[data-pause-controls-card="true"] img[data-xbox-glyph]')
      .count();
    expect(xboxGlyphCount).toBeGreaterThan(0);
    await expect(
      page.locator('[data-pause-controls-card="true"] [data-keycap="true"]'),
    ).toHaveCount(0);
    await expect(page).toHaveScreenshot("pause-xbox.png");

    // 7. Mission Victory overlay with S rank & stats over Extraction Helipad
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["closePause"]?.();
      dbg?.getActive()?.actions?.["startGame"]?.("operator");
      dbg?.getActive()?.actions?.["triggerExtraction"]?.();
      dbg?.getActive()?.actions?.["setPlayerPose"]?.(0, 62, 0, -0.05);
      dbg?.getActive()?.actions?.["triggerVictory"]?.();
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="gameover"]')).toBeVisible();
    await expect(page.locator('[data-gameover-field="rank"]')).toHaveText("S");
    await expect(page.locator('[data-gameover-action="launcher"]')).toBeVisible();
    await expect(page).toHaveScreenshot("mission-victory.png");

    // Clean Return to Launcher via Victory overlay button -> verify Babylon runtime disposed
    await page.locator('[data-gameover-action="launcher"]').click();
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
