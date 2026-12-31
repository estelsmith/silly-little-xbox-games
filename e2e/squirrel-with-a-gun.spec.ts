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

test.describe("Squirrel With a Gun (3D Babylon.js)", () => {
  test("launches into sunlit cul-de-sac, renders gameplay, recoil-jetpack, takedown, pause modes, victory & returns to launcher", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Select Card 7 (Squirrel With a Gun, index 6 in 3-column grid) and launch
    await launchLauncherCard(page, 6, "squirrel-with-a-gun", 3);

    const babylonCanvas = page.locator(
      'canvas[data-game-runtime="babylon"][data-game-id="squirrel-with-a-gun"]',
    );
    await expect(babylonCanvas).toBeVisible();
    const box = await babylonCanvas.boundingBox();
    expect(box?.width).toBe(1280);
    expect(box?.height).toBe(720);

    // Wait for progressive loading + Stage 1 compiled 3D .glb models (9 core + oak-tree; boss-tank lazy-loads on Stage 5)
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

    // 1. Title Overlay with 5-Stage Level Selector over the sunlit suburban cul-de-sac
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setLevel"]?.("cookout-cul-de-sac", true);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-title-overlay="true"]')).toBeVisible();
    await expect(page.locator('[data-menu-option="start"]')).toBeVisible();
    await expect(page.locator("[data-stage-card]")).toHaveCount(5);
    await expect(page.locator('[data-stage-card="cookout-cul-de-sac"]')).toHaveClass(/selected/);
    await expect(page).toHaveScreenshot("01-title-overlay.png");

    // Interactive stage switching on the Title screen swaps the live 3D background diorama
    await page.locator('[data-stage-card="secret-bunker"]').click();
    await waitForAnimationFrames(page, 3);
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["levelId"])).toBe(
      "secret-bunker",
    );
    await expect(page.locator('[data-stage-card="secret-bunker"]')).toHaveClass(/selected/);

    await page.locator('[data-stage-card="cookout-cul-de-sac"]').click();
    await waitForAnimationFrames(page, 3);
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["levelId"])).toBe(
      "cookout-cul-de-sac",
    );

    // 2. Close 3rd-person over-the-shoulder Pistol gameplay in front of Yellow Ranch, picket fence,
    //    Men-in-Black Agent, trash bin, and Golden Acorn + acorn reticle + bullet-pip arc & 4 golden Reload Circles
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
      dbg?.getActive()?.actions?.["setWeapon"]?.("pistol");
      dbg?.getActive()?.actions?.["setAmmo"]?.(7, 4);
      dbg?.getActive()?.actions?.["setPose"]?.(-1.8, 0, -21.5, -0.92, 0.04);
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-acorn-reticle="true"]')).toBeVisible();
    await expect(page.locator('[data-ammo-arc="true"]')).toBeVisible();
    await expect(page.locator('[data-golden-acorns="true"]')).toBeVisible();
    await expect(page.locator('[data-weapon-name="true"]')).toContainText("9MM PISTOL");
    await expect(page).toHaveScreenshot("02-suburb-gameplay-pistol.png");

    // 3. Mid-air upside-down SMG Recoil-Jetpack pose over the cul-de-sac & floating brown acorn arcs
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setAirborneJetpackPreview"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    const jetpackState = await page.evaluate(() => window.__GAME_DEBUG__?.getState());
    expect(jetpackState?.["equippedWeapon"]).toBe("smg");
    expect(jetpackState?.["grounded"]).toBe(false);
    await expect(page).toHaveScreenshot("03-smg-recoil-jetpack.png");

    // 4. Cinematic Slow-Mo Takedown Finisher close-up on an Agent
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["resetRun"]?.(false);
      dbg?.getActive()?.actions?.["triggerTakedownState"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-takedown-letterbox="true"]')).toBeVisible();
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["takedownActive"])).toBe(
      true,
    );
    await expect(page).toHaveScreenshot("04-takedown-slowmo.png");

    // 5. Live interactive gameplay: unfreeze, move with KeyW, jump with Space, fire & verify recoil/ammo
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["resetRun"]?.(false);
      dbg?.getActive()?.actions?.["clearToast"]?.();
      dbg?.invoke("freezeSim", false);
    });
    await waitForAnimationFrames(page, 3);

    const startZ = await page.evaluate(() => Number(window.__GAME_DEBUG__?.getState()?.["z"] ?? 0));
    await pressKeyHeld(page, "KeyW", 12);
    const movedZ = await page.evaluate(() => Number(window.__GAME_DEBUG__?.getState()?.["z"] ?? 0));
    expect(movedZ).toBeGreaterThan(startZ + 0.35);

    // Acquire pointer lock on canvas first, then jump with Space and fire -> verify jump lift, ammo & recoil kickback
    await page.mouse.click(640, 360);
    await waitForAnimationFrames(page, 2);

    const ammoBeforeShot = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["ammo"] ?? 0),
    );
    await page.keyboard.down("Space");
    await waitForAnimationFrames(page, 2);
    const jumpState = await page.evaluate(() => window.__GAME_DEBUG__?.getState());
    expect(jumpState?.["grounded"]).toBe(false);
    expect(Number(jumpState?.["y"] ?? 0)).toBeGreaterThan(0.15);

    const zBeforeShot = Number(jumpState?.["z"] ?? 0);
    await page.mouse.down({ button: "left" });
    await waitForAnimationFrames(page, 3);
    const postFireState = await page.evaluate(() => window.__GAME_DEBUG__?.getState());
    await page.mouse.up({ button: "left" });
    await page.keyboard.up("Space");
    await waitForAnimationFrames(page, 2);

    expect(Number(postFireState?.["ammo"] ?? ammoBeforeShot)).toBeLessThan(ammoBeforeShot);
    expect(Number(postFireState?.["z"] ?? zBeforeShot)).toBeLessThan(zBeforeShot - 0.1);

    // 6. Pause Menu in Keyboard & Mouse mode (0 Xbox glyphs)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["resetRun"]?.(false);
      dbg?.getActive()?.actions?.["setPose"]?.(-1.8, 0, -21.5, -0.92, 0.04);
      dbg?.getActive()?.actions?.["clearToast"]?.();
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["setPaused"]?.(true);
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-pause-overlay="true"]')).toBeVisible();
    await expect(page.locator('[data-pause-option="stage-select"]')).toBeVisible();
    await expect(
      page.locator('[data-pause-controls-card="true"] [data-input-mode="keyboard-mouse"]'),
    ).toBeVisible();
    await expect(
      page.locator('[data-pause-controls-card="true"] img[data-xbox-glyph]'),
    ).toHaveCount(0);
    await expect(page).toHaveScreenshot("05-pause-kbm.png");

    // 7. Pause Menu in Xbox Controller mode (flat Xbox glyphs > 0, 0 PC keycaps)
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setInputMode"]?.("xbox");
    });
    await waitForAnimationFrames(page, 4);
    await expect(
      page.locator('[data-pause-controls-card="true"] [data-input-mode="xbox"]'),
    ).toBeVisible();
    const xboxGlyphCount = await page
      .locator('[data-pause-controls-card="true"] img[data-xbox-glyph]')
      .count();
    expect(xboxGlyphCount).toBeGreaterThan(0);
    await expect(page.locator('[data-pause-controls-card="true"] .sq-keycap')).toHaveCount(0);
    await expect(page).toHaveScreenshot("06-pause-xbox.png");
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setInputMode"]?.(null);
    });

    // 8. Victory ("HEIST COMPLETE!") overlay with Next Stage & Change Stage actions
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["resetRun"]?.(false);
      dbg?.getActive()?.actions?.["setPose"]?.(-1.8, 0, -21.5, -0.92, 0.04);
      dbg?.getActive()?.actions?.["clearToast"]?.();
      dbg?.getActive()?.actions?.["triggerVictory"]?.();
    });
    await waitForAnimationFrames(page, 4);
    await expect(page.locator('[data-end-overlay="true"]')).toBeVisible();
    await expect(page.locator('[data-heist-rank="true"]')).toBeVisible();
    await expect(page.locator(".sq-end-title")).toContainText("HEIST COMPLETE!");
    await expect(page.locator('[data-end-option="next-stage"]')).toBeVisible();
    await expect(page.locator('[data-end-option="stage-select"]')).toBeVisible();
    await expect(page).toHaveScreenshot("07-victory-heist.png");

    // 9. Stage 2: Secret Bunker — steel catwalk over molten lava, red target panels & laser-shielded Golden Acorn
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setLevel"]?.("secret-bunker", false);
      dbg?.getActive()?.actions?.["setWeapon"]?.("smg");
      dbg?.getActive()?.actions?.["setAmmo"]?.(24, 4);
      dbg?.getActive()?.actions?.["setPose"]?.(-6.8, 3.0, 1.8, -1.42, -0.14);
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["levelId"])).toBe(
      "secret-bunker",
    );
    await expect(page.locator('[data-stage-objective="true"]')).toBeVisible();
    await expect(page.locator('[data-stage-objective="true"]')).toContainText("TARGETS");
    await expect(page).toHaveScreenshot("08-level2-secret-bunker.png");

    // 10. Stage 3: Splash Zone — bright resort pool deck overlooking shimmering pool, sloped water slides, pool rings & diving board
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setLevel"]?.("splash-zone", false);
      dbg?.getActive()?.actions?.["setWeapon"]?.("pistol");
      dbg?.getActive()?.actions?.["setAmmo"]?.(8, 4);
      dbg?.getActive()?.actions?.["setPose"]?.(-2.8, 1.1, -24.5, 0.08, -0.05);
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["levelId"])).toBe(
      "splash-zone",
    );
    await expect(page.locator('[data-stage-objective="true"]')).toBeVisible();
    await expect(page.locator('[data-stage-objective="true"]')).toContainText("SLIDE FAST PASS");
    await expect(page).toHaveScreenshot("09-level3-splash-zone.png");

    // 11. Stage 4: Platforms in the Sky — floating golden islands, moving lifts, pastel bounce pads, acorn arcs & Summit Flagpole
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setLevel"]?.("platforms-in-the-sky", false);
      dbg?.getActive()?.actions?.["setWeapon"]?.("smg");
      dbg?.getActive()?.actions?.["setAmmo"]?.(24, 4);
      dbg?.getActive()?.actions?.["setPose"]?.(-2.6, 2.0, -23.4, 0.0, -0.02);
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["levelId"])).toBe(
      "platforms-in-the-sky",
    );
    await expect(page.locator('[data-stage-objective="true"]')).toBeVisible();
    await expect(page.locator('[data-stage-objective="true"]')).toContainText("SKY ISLANDS");
    await expect(page).toHaveScreenshot("10-level4-platforms-sky.png");

    // 12. Stage 5: Father's Tank Hangar — armored boss tank showdown with glowing treads, open-hatch stun verification & Boss Tank HUD
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setLevel"]?.("fathers-tank-hangar", false);
      dbg?.getActive()?.actions?.["setWeapon"]?.("rocket");
      dbg?.getActive()?.actions?.["setAmmo"]?.(2, 4);
      dbg?.getActive()?.actions?.["setPose"]?.(-4.2, 0, 2.6, 0.56, 0.07);
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["modelsReady"] === true,
      undefined,
      { timeout: 15_000 },
    );
    await waitForAnimationFrames(page, 4);
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.["levelId"])).toBe(
      "fathers-tank-hangar",
    );
    await expect(page.locator('[data-boss-bar="true"]')).toBeVisible();
    await expect(page.locator('[data-boss-bar="true"]')).toContainText("FATHER'S TANK");
    // Stun tank to reveal open top hatch + golden cupola halo + gold Boss HP bar
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["setBossTankStunned"]?.();
      dbg?.getActive()?.actions?.["clearToast"]?.();
    });
    await waitForAnimationFrames(page, 4);
    const stunnedBoss = await page.evaluate(
      () =>
        window.__GAME_DEBUG__?.getState()?.["bossTank"] as
          { readonly state?: string; readonly treadsIntact?: number } | undefined,
    );
    expect(stunnedBoss?.state).toBe("stunned_hatch_open");
    expect(stunnedBoss?.treadsIntact).toBe(0);
    await expect(page.locator('[data-boss-bar="true"]')).toHaveClass(/tank-stunned/);
    await expect(page.locator('[data-boss-bar="true"]')).toContainText("HATCH OPEN!");
    await expect(page).toHaveScreenshot("11-level5-fathers-tank.png");

    // 13. Clean exit back to Launcher -> Babylon canvas disposed & Excalibur launcher resumed
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["setPaused"]?.(true);
    });
    await waitForAnimationFrames(page, 3);
    await page.locator('[data-pause-option="launcher"]').click();
    await waitForScene(page, "launcher");
    await page.waitForFunction(() => window.__GAME_DEBUG__?.getActive() === null, undefined, {
      timeout: 5_000,
    });
    await expect(babylonCanvas).toHaveCount(0);

    errors.assertNoErrors();
  });
});
