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
  test("launches from launcher, waits for all 31 .glb models, exercises live controls, captures 9 deterministic frames, verifies victory & returns to launcher", async ({
    page,
  }) => {
    test.setTimeout(150_000);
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

    // Wait cleanly for all 31 compiled Blender .glb models to load before capturing screenshots
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["preloadModels"]?.();
    });
    await page.waitForFunction(
      () => Number(window.__GAME_DEBUG__?.getState()?.["modelsLoaded"] ?? 0) >= 31,
      undefined,
      { timeout: 30_000 },
    );

    const activeLights = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["activeLights"] ?? 99),
    );
    expect(activeLights).toBeLessThanOrEqual(4);

    // 1. Title screen: Live 3D Slayer Diorama (slayer-diorama.glb) + Sentinel Courtyard + blazing Hell Rift + forged-ember Title menu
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
    const dioramaAnimated = await page.evaluate(() =>
      Boolean(window.__GAME_DEBUG__?.getState()?.["dioramaAnimated"]),
    );
    expect(dioramaAnimated).toBe(true);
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

    // 2. Active FPS combat courtyard with .glb Shield Saw + Combat Shotgun, Imp Stalker, Shield Soldier & Hell Knight
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["spawnCombatShowcase"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    const combatRiggedCount = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["riggedEnemies"] ?? 0),
    );
    expect(combatRiggedCount).toBeGreaterThanOrEqual(3);
    await expect(page.locator('[data-hud="playing"]')).toBeVisible();
    await expect(page.locator('[data-compass="true"]')).toBeVisible();
    await expect(page.locator('[data-currencies="true"]')).toBeVisible();
    await expect(page.locator('[data-shield-teeth="true"]')).toHaveAttribute(
      "data-retracted",
      "false",
    );
    await expect(page).toHaveScreenshot("02-combat-courtyard.png");

    // 3. Green Hell Surge Parry + active Shield Rune (Heaven Splitter) flash + reflected green bolt & emerald parry vignette
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["spawnCombatShowcase"]?.();
      actions?.["equipShieldRune"]?.("heaven-splitter");
      actions?.["spawnIncomingParryOrb"]?.();
      actions?.["triggerParryShowcase"]?.();
      actions?.["resetVisualPhase"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-portrait-mood="parry"]')).toBeVisible();
    await expect(page.locator('[data-shield-rune="heaven-splitter"]')).toBeVisible();
    await expect(page).toHaveScreenshot("03-shield-parry-rune.png");

    // 4. Superheated White-Hot Metal & spinning .glb Shield Saw embedded in Armored Hell Knight + retracted saw-teeth on Shield Dial
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["spawnSuperheatShowcase"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-shield-teeth="true"]')).toHaveAttribute(
      "data-retracted",
      "true",
    );
    await expect(page).toHaveScreenshot("04-superheat-shield-stun.png");

    // 5. 3-Card Sentinel Shrine Upgrade Menu (GUNS, SHIELD, MELEE) over glowing Sentinel Shrine altar
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["startRun"]?.();
      actions?.["grantCurrencies"]?.(250, 3, 2, 2);
      actions?.["openShrine"]?.();
      actions?.["resetVisualPhase"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="shrine"]')).toBeVisible();
    await expect(page.locator('[data-shrine-card="guns"]')).toBeVisible();
    await expect(page.locator('[data-shrine-card="shield"]')).toBeVisible();
    await expect(page.locator('[data-shrine-card="melee"]')).toBeVisible();
    await expect(page).toHaveScreenshot("05-sentinel-shrine.png");

    // 6. 0.15x Slow-Mo Radial Weapon Wheel displaying all 8 firearms + melee/rune toggles over live combat
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["spawnCombatShowcase"]?.();
      actions?.["equipWeapon"]?.("super-shotgun", true);
      actions?.["openWeaponWheel"]?.(true);
      actions?.["resetVisualPhase"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="weapon-wheel"]')).toBeVisible();
    await expect(page.locator("[data-wheel-weapon]")).toHaveCount(8);
    await expect(page).toHaveScreenshot("06-weapon-wheel.png");

    // 7. Wave 4 Vagary Champion Boss (.glb spider champion + chartreuse Acid Pool) + Top-Center Crimson Boss HP & Violet Stagger Bar + Plasma Accelerator
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["openWeaponWheel"]?.(false);
      actions?.["startBossFight"]?.();
      actions?.["resetVisualPhase"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    const bossZone = await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["activeZone"]);
    expect(bossZone).toBe("citadel");
    const bossRiggedCount = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["riggedEnemies"] ?? 0),
    );
    expect(bossRiggedCount).toBeGreaterThanOrEqual(1);
    await expect(page.locator('[data-boss-bar="true"]')).toBeVisible();
    await expect(page.locator('[data-boss-hp-fill="true"]')).toBeVisible();
    await expect(page.locator('[data-boss-stagger-fill="true"]')).toBeVisible();
    await expect(
      page.locator('[data-reticle-style="plasma-ring"] [data-reticle-geom="plasma-ring"]'),
    ).toBeVisible();
    await expect(page).toHaveScreenshot("07-vagary-boss.png");

    // 8. Wave 5 Atlan Mech vs. Hell Titan colossal showdown with sculpted dual gauntlets, towering Hell Titan .glb, dedicated Atlan Visor HUD & zero infantry cluster bleed
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      dbg?.invoke("freezeSim", true);
      actions?.["setInputMode"]?.("keyboard-mouse");
      actions?.["startAtlanClimax"]?.();
      actions?.["resetVisualPhase"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    const titanRiggedCount = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["riggedEnemies"] ?? 0),
    );
    expect(titanRiggedCount).toBeGreaterThanOrEqual(1);
    await expect(page.locator('[data-atlan-visor="true"]')).toBeVisible();
    await expect(page.locator('[data-atlan-controls-left="true"]')).toBeVisible();
    await expect(page.locator('[data-atlan-controls-right="true"]')).toBeVisible();
    await expect(page.locator('[data-shield-cluster="true"]')).not.toBeVisible();
    await expect(page.locator('[data-weapon-cluster="true"]')).not.toBeVisible();
    await expect(page.locator('[data-reticle-pips="true"]')).not.toBeVisible();
    await expect(page.locator('[data-boss-bar="true"]')).toBeVisible();
    await expect(page.locator('[data-atlan-meter="true"]')).toBeVisible();
    await expect(page).toHaveScreenshot("08-atlan-climax.png");

    // Assert KBM Pause + Controls Guide cleanly before capturing Xbox Sliders screenshot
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
    await waitForAnimationFrames(page, 3);
    await expect(page.locator('[data-overlay="paused"]')).toBeVisible();
    await expect(page.locator('[data-panel="controls"]')).toBeVisible();
    await expect(page.locator('[data-panel="controls"] img[data-xbox-glyph]')).toHaveCount(0);
    const kbmKeycapCount = await page.locator('[data-panel="controls"] .hb-keycap').count();
    expect(kbmKeycapCount).toBeGreaterThan(0);

    // 9. Pause Menu with live Difficulty Sliders & authentic Xbox button glyphs (src/shared/xboxIcons.ts)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      actions?.["setInputMode"]?.("gamepad");
      actions?.["setDifficultySliders"]?.({
        preset: "ultra-violence",
        gameSpeed: 1.1,
        parryWindowTier: 2,
        projectileSpeedTier: 4,
      });
      actions?.["setSlidersPanelOpen"]?.(true);
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-panel="sliders"]')).toBeVisible();
    const xboxGlyphCount = await page
      .locator('[data-overlay="paused"] img[data-xbox-glyph]')
      .count();
    expect(xboxGlyphCount).toBeGreaterThan(0);
    await expect(page.locator('[data-overlay="paused"] .hb-hint-footer .hb-keycap')).toHaveCount(0);
    await expect(page).toHaveScreenshot("09-pause-sliders-xbox.png");

    // Verify Victory overlay & clean Return to Launcher -> Babylon canvas disposed & launcher resumes
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      const actions = dbg?.getActive()?.actions;
      actions?.["setInputMode"]?.(null);
      actions?.["setSlidersPanelOpen"]?.(false);
      actions?.["setPaused"]?.(false);
      actions?.["forceVictory"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-overlay="victory"]')).toBeVisible();

    await page
      .locator('[data-overlay="victory"]')
      .getByRole("button", { name: "RETURN TO LAUNCHER" })
      .click();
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
