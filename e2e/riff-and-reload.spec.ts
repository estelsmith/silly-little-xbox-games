import { expect, test } from "@playwright/test";
import {
  attachErrorCollectors,
  clickCanvasAt,
  enterLauncherFromSplash,
  pressKeyHeld,
  waitForAnimationFrames,
  waitForAppReady,
  waitForScene,
} from "./helpers.ts";

const PAUSE_LAUNCHER_BUTTON = { x: 780, y: 582 };

test.describe("Riff & Reload Visual Regression", () => {
  test("renders deterministic gameplay, new enemies & props, Boss/Overdrive HUD, Encore Perks, Pause, and Game Over", async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Launch Riff & Reload (Card 1 is focused by default) -> opens Join Lobby
    await pressKeyHeld(page, "Enter");
    await waitForScene(page, "riff-and-reload");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getActive()?.gameId === "riff-and-reload",
      undefined,
      { timeout: 10_000 },
    );

    const lobbySnapshot = await page.evaluate(() => ({
      state: window.__GAME_DEBUG__?.getState() ?? null,
      cursor: document.querySelector("canvas")?.style.cursor ?? null,
    }));
    expect(lobbySnapshot.state?.isLobby).toBe(true);
    expect(lobbySnapshot.state?.playerCount).toBe(1);
    expect(lobbySnapshot.cursor).toBe("default");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("00-riff-lobby.png");

    // Press Menu / Escape to start live 1P gameplay from the Lobby
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.isLobby === false,
      undefined,
      { timeout: 5_000 },
    );

    // 0. Verify real mouse movement aims the reticle & keeps the OS cursor hidden,
    //    then snapshot a strict-tolerance crop covering all thin-line overlays & pickup icons:
    //    center beat ring, fading sight line + reticle, active reload sweet-spot bar,
    //    health/grenade/weapon pickups, and armed grenade blast warning ring.
    await page.mouse.move(920, 310);
    await waitForAnimationFrames(page, 3);
    const liveMouseAim = await page.evaluate(() => ({
      state: window.__GAME_DEBUG__?.getState() ?? null,
      cursor: document.querySelector("canvas")?.style.cursor ?? null,
    }));
    expect(liveMouseAim.cursor).toBe("none");
    expect(Number(liveMouseAim.state?.aimTargetX)).toBeGreaterThan(880);
    expect(Number(liveMouseAim.state?.aimTargetY)).toBeLessThan(340);

    const overlayShowcase = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("freezeSim", true);
      dbg.invoke("clearEnemies");

      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");
      actions.setPlayerPos?.(640, 360);
      actions.setBeatPhase?.(0.5);
      actions.setAimTarget?.(920, 310);
      dbg.invoke("recoil", 0.3);
      actions.setReloadProgress?.(0.25);
      actions.spawnPickup?.("health", 560, 290);
      actions.spawnPickup?.("grenade", 640, 290);
      actions.spawnPickup?.("weapon", 720, 290);
      actions.spawnGrenade?.(410, 360, 0.2);

      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });

    expect(overlayShowcase.cursor).toBe("none");
    expect(overlayShowcase.state?.isReloading).toBe(true);
    expect(overlayShowcase.state?.reloadProgress).toBe(0.25);
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("07-riff-overlays-and-pickups.png", {
      clip: { x: 260, y: 220, width: 720, height: 280 },
      maxDiffPixelRatio: 0.001,
    });

    // 1. Deterministic gameplay state with distinct enemy silhouettes, stage props, aim line + recoil bloom
    await page.mouse.move(920, 300);
    const gameplaySnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("freezeSim", true);
      dbg.invoke("clearEnemies");

      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");
      actions.setReloadProgress?.(-1);
      actions.setPlayerPos?.(640, 360);
      actions.setBeatPhase?.(0.5);
      dbg.invoke("recoil", 0.5);
      actions.spawnEnemy?.("rusher", 850, 220);
      actions.spawnEnemy?.("shooter", 900, 420);
      actions.spawnEnemy?.("spreader", 420, 240);
      actions.spawnEnemy?.("brute", 400, 460);
      actions.spawnEnemy?.("pyro", 760, 490);
      actions.spawnEnemy?.("shielded", 520, 230);

      dbg.invoke("stepFrame");
      dbg.invoke("stepFrame");
      actions.setAimTarget?.(920, 300);
      actions.setBeatPhase?.(0.5);

      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });

    expect(gameplaySnapshot.cursor).toBe("none");
    expect(gameplaySnapshot.state?.enemyCount).toBe(6);
    expect(gameplaySnapshot.state?.hp).toBe(100);
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("01-riff-gameplay.png");

    // 2. Low HP, 1 grenade, Wave 5, Boss Amp Golem + Overdrive + Amp Blast Ready + PC Debug Panel
    const debugPanelSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("hp", 15);
      dbg.invoke("grenades", 1);
      dbg.invoke("wave", 5);
      dbg.invoke("fillAmpBlast");
      const actions = dbg.getActive()?.actions;
      actions?.spawnEnemy?.("boss", 640, 200);
      dbg.invoke("stepFrame");
      dbg.invoke("stepFrame");
      dbg.setPanelOpen(true);
      return {
        state: dbg.getState(),
        isPanelOpen: dbg.isPanelOpen(),
      };
    });

    expect(debugPanelSnapshot.isPanelOpen).toBe(true);
    expect(debugPanelSnapshot.state?.hp).toBe(15);
    expect(debugPanelSnapshot.state?.grenades).toBe(1);
    expect(debugPanelSnapshot.state?.wave).toBe(5);
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("02-riff-debug-panel.png");

    // Clicking a debug checkbox or perk toggle must never steal keyboard focus (Space must not re-toggle it)
    const godModeCheckbox = page.locator('#game-debug-panel [data-debug-control-id="godMode"]');
    await godModeCheckbox.click();
    const afterGodClick = await page.evaluate(() => {
      const panel = document.getElementById("game-debug-panel");
      return {
        isGodMode: window.__GAME_DEBUG__?.getState()?.isGodMode ?? false,
        panelHasFocus: panel !== null && panel.contains(document.activeElement),
      };
    });
    expect(afterGodClick.isGodMode).toBe(true);
    expect(afterGodClick.panelHasFocus).toBe(false);

    await page.keyboard.press("Space");
    const afterSpaceKey = await page.evaluate(
      () => window.__GAME_DEBUG__?.getState()?.isGodMode ?? false,
    );
    expect(afterSpaceKey).toBe(true);
    await godModeCheckbox.click();

    // Verify debug panel perk checklist: toggle individual perk, Give All Perks, then Clear
    const steadyHandsBox = page.locator(
      '#game-debug-panel [data-debug-control-id="perk:steady_hands"]',
    );
    await steadyHandsBox.click();
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.ownedPerks ?? [])).toEqual([
      "steady_hands",
    ]);

    await page.locator('#game-debug-panel [data-debug-control-id="perks:all"]').click();
    expect(
      await page.evaluate(() => (window.__GAME_DEBUG__?.getState()?.ownedPerks as string[]).length),
    ).toBe(11);

    await page.locator('#game-debug-panel [data-debug-control-id="perks:clear"]').click();
    expect(await page.evaluate(() => window.__GAME_DEBUG__?.getState()?.ownedPerks ?? [])).toEqual(
      [],
    );

    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("hp", 15);
      dbg?.invoke("grenades", 1);
      dbg?.setPanelOpen(false);
    });
    await waitForAnimationFrames(page, 2);

    // 3. Encore Perk Picker Overlay (controller navigation + confirm)
    const perkSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("openPerkPicker");
      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });
    expect(perkSnapshot.state?.isChoosingPerk).toBe(true);
    expect(perkSnapshot.cursor).toBe("default");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("05-riff-perk-picker.png");

    // Select the focused Encore Perk with Enter
    await pressKeyHeld(page, "Enter");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.isChoosingPerk === false,
      undefined,
      { timeout: 5_000 },
    );

    // Verify owned perk appears in state and top-left HUD, and showcase a hot 6x multiplier badge
    const afterFirstPerk = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("combo", 6);
      return dbg.getState();
    });
    expect(afterFirstPerk?.ownedPerks).toEqual(["ricochet_rounds"]);
    expect(afterFirstPerk?.comboMultiplier).toBe(6);
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("06-riff-owned-perks.png");

    // Open a second picker, verify ricochet_rounds is NOT re-offered, and pick a second perk
    const secondOffer = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("openPerkPicker");
      return dbg.getState();
    });
    expect(secondOffer?.isChoosingPerk).toBe(true);
    expect(secondOffer?.perkChoices).not.toContain("ricochet_rounds");
    await pressKeyHeld(page, "Enter");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.isChoosingPerk === false,
      undefined,
      { timeout: 5_000 },
    );

    const afterSecondPerk = await page.evaluate(() => window.__GAME_DEBUG__?.getState() ?? null);
    expect(Array.isArray(afterSecondPerk?.ownedPerks)).toBe(true);
    expect((afterSecondPerk?.ownedPerks as string[]).length).toBe(2);

    // 4. Pause Overlay
    const pauseSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("togglePause");
      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });

    expect(pauseSnapshot.state?.isPaused).toBe(true);
    expect(pauseSnapshot.cursor).toBe("default");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("03-riff-pause.png");

    // 5. Game Over Overlay
    const gameOverSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("triggerGameOver");
      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });

    expect(gameOverSnapshot.state?.isGameOver).toBe(true);
    expect(gameOverSnapshot.cursor).toBe("default");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("04-riff-gameover.png");

    // 6. Retry resets HP to 100, then Pause -> Launcher cleans up debug handle & cursor
    await pressKeyHeld(page, "Enter");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.isGameOver === false,
      undefined,
      { timeout: 5_000 },
    );
    const afterRetry = await page.evaluate(() => window.__GAME_DEBUG__?.getState() ?? null);
    expect(afterRetry?.isGameOver).toBe(false);
    expect(afterRetry?.hp).toBe(100);
    expect(afterRetry?.ownedPerks).toEqual([]);
    expect(afterRetry?.isSimFrozen).toBe(false);
    expect(afterRetry?.isDebugPanelPaused).toBe(false);

    // Opening debug panel with Backquote auto-pauses live gameplay & shows cursor; closing resumes
    await page.keyboard.press("Backquote");
    const whileDebugOpen = await page.evaluate(() => ({
      isOpen: window.__GAME_DEBUG__?.isPanelOpen() ?? false,
      state: window.__GAME_DEBUG__?.getState() ?? null,
      cursor: document.querySelector("canvas")?.style.cursor ?? null,
    }));
    expect(whileDebugOpen.isOpen).toBe(true);
    expect(whileDebugOpen.state?.isDebugPanelPaused).toBe(true);
    expect(whileDebugOpen.cursor).toBe("default");

    // Debug spawn button queues a telegraphed edge spawn (enemy appears only after panel closes)
    const enemiesBeforeSpawn = Number(whileDebugOpen.state?.enemyCount ?? 0);
    await page.locator('#game-debug-panel [data-debug-control-id="spawnRusher"]').click();
    const enemiesWhilePaused = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.enemyCount ?? 0),
    );
    expect(enemiesWhilePaused).toBe(enemiesBeforeSpawn);

    await page.keyboard.press("Backquote");
    const afterDebugClose = await page.evaluate(() => ({
      isOpen: window.__GAME_DEBUG__?.isPanelOpen() ?? false,
      state: window.__GAME_DEBUG__?.getState() ?? null,
      cursor: document.querySelector("canvas")?.style.cursor ?? null,
    }));
    expect(afterDebugClose.isOpen).toBe(false);
    expect(afterDebugClose.state?.isDebugPanelPaused).toBe(false);
    expect(afterDebugClose.cursor).toBe("none");

    // Exhaust all 11 Encore Perks, then verify the selector stops opening once none remain
    for (let i = 0; i < 11; i += 1) {
      const opened = await page.evaluate(() => {
        const dbg = window.__GAME_DEBUG__;
        if (!dbg) throw new Error("Debug bridge missing");
        dbg.invoke("openPerkPicker");
        return dbg.getState();
      });
      expect(opened?.isChoosingPerk).toBe(true);
      await pressKeyHeld(page, "Enter");
      await page.waitForFunction(
        () => window.__GAME_DEBUG__?.getState()?.isChoosingPerk === false,
        undefined,
        { timeout: 5_000 },
      );
    }
    const afterAllPerks = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("openPerkPicker");
      return dbg.getState();
    });
    expect(afterAllPerks?.isChoosingPerk).toBe(false);
    expect((afterAllPerks?.ownedPerks as string[]).length).toBe(11);

    // 7. 2-Player Local Co-op showcase: grouped left/right HUD + cyan P2 + dual-row Encore Perk Picker
    const coopGameplayState = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("resetMatch");
      dbg.invoke("freezeSim", true);
      dbg.invoke("clearEnemies");
      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");
      actions.setCoopEnabled?.(true);
      dbg.invoke("wave", 4);
      dbg.invoke("clearEnemies");
      dbg.invoke("combo", 6);
      dbg.invoke("fillAmpBlast");
      actions.setPlayerPos?.(520, 360);
      actions.setAimTarget?.(760, 300);
      actions.setWeapon?.("shotgun");
      actions.setPerk?.("steady_hands", true, 0);
      actions.setPerk?.("ricochet_rounds", true, 0);
      actions.setP2Pos?.(760, 420);
      actions.setP2AimTarget?.(960, 320);
      actions.setP2Weapon?.("assault_rifle");
      actions.setPerk?.("quick_hands", true, 1);
      actions.setPerk?.("vampiric_riff", true, 1);
      actions.setBeatPhase?.(0.5);
      actions.spawnEnemy?.("rusher", 940, 260);
      actions.spawnEnemy?.("shooter", 340, 440);
      dbg.invoke("stepFrame");
      return dbg.getState();
    });
    expect(coopGameplayState?.playerCount).toBe(2);
    expect(coopGameplayState?.p2Weapon).toBe("assault_rifle");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("08-riff-coop-gameplay.png");

    // Dual-row color-coded 2P Encore Perk Picker (P1 green top row, P2 cyan bottom row)
    const coopPerkState = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("openPerkPicker");
      return dbg.getState();
    });
    expect(coopPerkState?.isChoosingPerk).toBe(true);
    expect((coopPerkState?.p2PerkChoices as string[]).length).toBe(3);
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("09-riff-coop-perk-picker.png");

    // Reset back to playable state so Pause -> Launcher flow works identically
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("resetMatch");
      dbg?.invoke("togglePause");
    });
    await waitForAnimationFrames(page, 3);
    await clickCanvasAt(page, PAUSE_LAUNCHER_BUTTON.x, PAUSE_LAUNCHER_BUTTON.y);
    await waitForScene(page, "launcher", 5_000);
    await page.waitForFunction(() => window.__GAME_DEBUG__?.getActive() === null, undefined, {
      timeout: 5_000,
    });

    const cursorAfterReturn = await page.evaluate(
      () => document.querySelector("canvas")?.style.cursor ?? null,
    );
    expect(cursorAfterReturn).toBe("default");

    errors.assertNoErrors();
  });
});
