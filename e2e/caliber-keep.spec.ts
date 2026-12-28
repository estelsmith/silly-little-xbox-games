import { expect, test } from "@playwright/test";
import {
  attachErrorCollectors,
  enterLauncherFromSplash,
  launchLauncherCard,
  pressKeyHeld,
  returnToLauncherFromPause,
  waitForAnimationFrames,
  waitForAppReady,
} from "./helpers.ts";

test.describe("Caliber Keep Visual Regression", () => {
  test("launches from scrolled launcher, exercises live controls, captures deterministic Garrison/Combat/Chest/Armory/Boss/Map/Pause/Codex/GunWheel/GameOver frames & returns to launcher", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Card index 10 in src/games/registry.ts (row 3, col 1 in 3-column scrollable grid)
    await launchLauncherCard(page, 10, "caliber-keep", 3);

    // Wait for all 9 compiled PNG sprite sheets to finish decoding
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["spritesLoaded"] === true,
      undefined,
      { timeout: 15_000 },
    );

    // 1. Walkable Garrison Hub (Trooper selected, lounging Raiders, Bolt & Sprocket stand, north Keep archway)
    const garrisonSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");
      actions["setGamepadMode"]?.(false);
      actions["selectGungeoneer"]?.("marine");
      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });
    expect(garrisonSnapshot.state?.["phase"]).toBe("select");
    expect(garrisonSnapshot.state?.["gungeoneer"]).toBe("marine");
    expect(garrisonSnapshot.state?.["spritesLoaded"]).toBe(true);
    expect(Number(garrisonSnapshot.state?.["cameraZoom"])).toBeCloseTo(1.34, 1);
    expect(garrisonSnapshot.cursor).toBe("default");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("01-garrison-character-select.png");

    // Live keyboard navigation in Garrison: KeyF (RB/bumperRight) -> Tracker, ShiftLeft (LB/bumperLeft) -> Trooper, Enter -> start run
    await pressKeyHeld(page, "KeyF");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["gungeoneer"] === "hunter",
      undefined,
      { timeout: 5_000 },
    );
    await pressKeyHeld(page, "ShiftLeft");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["gungeoneer"] === "marine",
      undefined,
      { timeout: 5_000 },
    );
    await pressKeyHeld(page, "Enter");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["phase"] === "playing",
      undefined,
      { timeout: 5_000 },
    );

    // Live gameplay input verification: walk, mouse aim, fire, Space dodge roll, Tab map, Escape pause/resume
    const startPos = await page.evaluate(() => {
      const st = window.__GAME_DEBUG__?.getState();
      return {
        x: Number(st?.["playerX"] ?? 0),
        y: Number(st?.["playerY"] ?? 0),
        clip: Number(st?.["clip"] ?? 0),
      };
    });

    await pressKeyHeld(page, "KeyD", 8);
    await page.mouse.move(920, 300);
    await waitForAnimationFrames(page, 2);
    await page.mouse.down({ button: "left" });
    await waitForAnimationFrames(page, 4);
    await page.mouse.up({ button: "left" });

    const afterLiveCombatInput = await page.evaluate(() => ({
      state: window.__GAME_DEBUG__?.getState() ?? null,
      cursor: document.querySelector("canvas")?.style.cursor ?? null,
    }));
    expect(afterLiveCombatInput.cursor).toBe("none");
    expect(Number(afterLiveCombatInput.state?.["playerX"])).toBeGreaterThan(startPos.x);
    expect(Number(afterLiveCombatInput.state?.["clip"])).toBeLessThan(startPos.clip);

    // Live dodge roll with PC Space binding
    await pressKeyHeld(page, "Space", 2);
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["isRolling"] === true,
      undefined,
      { timeout: 5_000 },
    );
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["isRolling"] === false,
      undefined,
      { timeout: 5_000 },
    );

    // Live Tab opens & closes translucent Silhouette Full Map
    await pressKeyHeld(page, "Tab");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["phase"] === "map",
      undefined,
      { timeout: 5_000 },
    );
    await pressKeyHeld(page, "Tab");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["phase"] === "playing",
      undefined,
      { timeout: 5_000 },
    );

    // Live Escape pause and Escape resume
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["isPaused"] === true,
      undefined,
      { timeout: 5_000 },
    );
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["phase"] === "playing",
      undefined,
      { timeout: 5_000 },
    );

    // 2. Active Combat Room (Iron Bastion — tight 1.74x follow camera, enemies, bullets, flipped table, Xbox HUD)
    const combatSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");

      actions["resetRun"]?.("marine", 1337);
      dbg.invoke("freezeSim", true);
      dbg.invoke("godMode", true);
      actions["setGamepadMode"]?.(true);
      actions["giveWeapon"]?.("ak-47");
      actions["givePassive"]?.("fat-bullets");
      actions["givePassive"]?.("scope");
      // Expire the passive pickup banner cleanly before framing combat & rooms
      for (let i = 0; i < 60; i += 1) {
        actions["stepFrame"]?.(50);
      }

      actions["enterCombatRoom"]?.();
      actions["clearRoom"]?.();
      actions["setResources"]?.({
        halfHearts: 5,
        armor: 2,
        blanks: 2,
        keys: 2,
        casings: 42,
      });

      // Position Raider behind the central table & flip it for tactical cover
      actions["setPlayerPos"]?.(420, 260);
      actions["setAimAngle"]?.(0.08);
      actions["flipNearestTable"]?.();

      // Spawn varied Shellkin across the right flank of the room
      actions["spawnEnemy"]?.("bullet-kin", 640, 200);
      actions["spawnEnemy"]?.("red-shotgun", 700, 300);
      actions["spawnEnemy"]?.("bullet-bat", 600, 390);
      actions["spawnEnemy"]?.("blue-shotgun", 740, 210);

      // Step deterministic frames so Shellkin fire bright white-core neon-red bullets across the arena
      for (let i = 0; i < 48; i += 1) {
        actions["stepFrame"]?.(40);
      }

      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });
    expect(combatSnapshot.state?.["roomKind"]).toBe("combat");
    expect(combatSnapshot.state?.["activeItem"]).toBe("supply-drop");
    expect(combatSnapshot.state?.["audioTotalClips"]).toBe(124);
    expect(Number(combatSnapshot.state?.["cameraZoom"])).toBeCloseTo(1.74, 1);
    expect(combatSnapshot.cursor).toBe("none");
    expect(Number(combatSnapshot.state?.["enemyCount"])).toBeGreaterThanOrEqual(4);
    expect(Number(combatSnapshot.state?.["bulletCount"])).toBeGreaterThan(0);
    const combatActorCount = Number(combatSnapshot.state?.["activeActorCount"] ?? 0);
    expect(combatActorCount).toBeGreaterThan(0);
    expect(combatActorCount).toBeLessThanOrEqual(320);
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("02-bastion-combat-bullets-and-table.png");

    // 2b. Slow-Mo Radial Gun Selection Wheel (18% timescale, multi-gun wheel + Synergy badge)
    const gunWheelSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");

      actions["giveWeapon"]?.("demon-head");
      actions["giveWeapon"]?.("shotgun-full");
      for (let i = 0; i < 60; i += 1) {
        actions["stepFrame"]?.(50);
      }
      actions["openGunWheel"]?.(true);
      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });
    expect(gunWheelSnapshot.state?.["gunWheelOpen"]).toBe(true);
    expect(gunWheelSnapshot.cursor).toBe("default");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("12-slowmo-gun-wheel.png");

    const afterGunWheelClose = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      actions?.["openGunWheel"]?.(false);
      return dbg.getState();
    });
    expect(afterGunWheelClose?.["gunWheelOpen"]).toBe(false);

    // Verify Blank shockwave clears bullets and decrements blank count, and Active Item use consumes charge
    const afterBlankAndActive = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      actions?.["triggerBlank"]?.();
      actions?.["stepFrame"]?.(32);
      const afterBlankState = dbg.getState();

      actions?.["giveActiveItem"]?.("molotov");
      const beforeUseState = dbg.getState();
      actions?.["useActiveItem"]?.();
      actions?.["stepFrame"]?.(32);
      const afterUseState = dbg.getState();

      // Expire the Molotov pickup banner cleanly before framing Chest/Shop/Boss rooms
      for (let i = 0; i < 80; i += 1) {
        actions?.["stepFrame"]?.(50);
      }

      return { afterBlankState, beforeUseState, afterUseState };
    });
    expect(afterBlankAndActive.afterBlankState?.["blanks"]).toBe(1);
    expect(afterBlankAndActive.afterBlankState?.["bulletCount"]).toBe(0);
    expect(afterBlankAndActive.beforeUseState?.["activeItem"]).toBe("molotov");
    expect(Number(afterBlankAndActive.beforeUseState?.["activeItemCharge"])).toBe(
      Number(afterBlankAndActive.beforeUseState?.["activeItemMaxCharge"]),
    );
    expect(Number(afterBlankAndActive.afterUseState?.["activeItemCharge"])).toBe(0);

    // 3. Chest Room (glowing chest + hooded acolyte statues + contextual E prompt + KBM HUD hints)
    const chestSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");

      actions["setGamepadMode"]?.(false);
      actions["enterChestRoom"]?.();
      actions["setPlayerPos"]?.(480, 336);
      actions["setAimAngle"]?.(-Math.PI / 2);
      actions["stepFrame"]?.(16);

      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });
    expect(chestSnapshot.state?.["roomKind"]).toBe("chest");
    expect(chestSnapshot.cursor).toBe("none");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("03-chest-room-and-loot.png");

    // 4. Bram's Armory (L-shaped counter + armorer + priced items + casings + BUY prompt)
    const shopSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");

      actions["enterShopRoom"]?.();
      actions["setResources"]?.({ casings: 65 });
      actions["setPlayerPos"]?.(400, 396);
      actions["setAimAngle"]?.(-Math.PI / 2);
      actions["stepFrame"]?.(16);

      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });
    expect(shopSnapshot.state?.["roomKind"]).toBe("shop");
    expect(shopSnapshot.state?.["casings"]).toBe(65);
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("04-bram-armory.png");

    // 5. Chamber 1 Boss Fight (King Cartridge + Herald + 1.42x boss camera + bottom-center Boss HP bar + radial rings)
    const bossSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");

      actions["setGamepadMode"]?.(true);
      actions["enterBossRoom"]?.();
      actions["spawnBossEncounter"]?.("bullet-king");
      actions["setPlayerPos"]?.(560, 480);
      actions["setAimAngle"]?.(-Math.PI / 2);

      // Advance deterministic frames so King Cartridge unleashes a full radial ring
      for (let i = 0; i < 36; i += 1) {
        actions["stepFrame"]?.(40);
      }

      const telemetry = actions["getTelemetry"]?.() as
        | {
            activeActors?: number;
            roomRedraws?: number;
            audioLoadedClips?: number;
            audioTotalClips?: number;
            cameraZoom?: number;
          }
        | undefined;

      return {
        state: dbg.getState(),
        telemetry: telemetry ?? null,
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });
    expect(bossSnapshot.state?.["roomKind"]).toBe("boss");
    expect(bossSnapshot.state?.["bossAlive"]).toBe(true);
    expect(Number(bossSnapshot.state?.["cameraZoom"])).toBeCloseTo(1.42, 1);
    expect(Number(bossSnapshot.state?.["bulletCount"])).toBeGreaterThan(0);
    expect(bossSnapshot.telemetry?.audioTotalClips).toBe(124);
    const bossActorCount = bossSnapshot.telemetry?.activeActors ?? 0;
    expect(bossActorCount).toBeGreaterThanOrEqual(combatActorCount);
    expect(bossActorCount).toBeLessThanOrEqual(360);
    expect(bossSnapshot.telemetry?.roomRedraws ?? 999).toBeLessThanOrEqual(20);
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("05-chamber-boss-king-cartridge.png");

    // 5b. ~11° Tilted Comic Boss Intro Title Card (bespoke portrait + epithet + quote)
    const bossIntroSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");

      actions["triggerBossIntro"]?.("bullet-king");
      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });
    expect(bossIntroSnapshot.state?.["phase"]).toBe("boss-intro");
    expect(bossIntroSnapshot.cursor).toBe("none");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("10-boss-intro-title-card.png");

    // Verify Boss Intro skips/completes cleanly back into active playing state
    const afterBossIntro = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      for (let i = 0; i < 40; i += 1) {
        actions?.["stepFrame"]?.(50);
      }
      return dbg.getState();
    });
    expect(afterBossIntro?.["phase"]).toBe("playing");

    // 6. Translucent Viewport-Wide Silhouette Full Map / Teleporter Modal
    const mapSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");

      actions["enterShopRoom"]?.();
      actions["setGamepadMode"]?.(true);
      actions["openMap"]?.(true);

      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });
    expect(mapSnapshot.state?.["phase"]).toBe("map");
    expect(mapSnapshot.cursor).toBe("default");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("06-full-dungeon-map.png");

    // Close map and return to active playing state
    await page.evaluate(() => {
      window.__GAME_DEBUG__?.getActive()?.actions?.["openMap"]?.(false);
    });
    await waitForAnimationFrames(page, 2);

    // 7. Pause Overlay (verify both KBM and Xbox glyph HUD/hints + dual Pause Guide cards + Armory Codex)
    const pauseKbmSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");

      actions["setGamepadMode"]?.(false);
      actions["setPaused"]?.(true);
      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });
    expect(pauseKbmSnapshot.state?.["isPaused"]).toBe(true);
    expect(pauseKbmSnapshot.cursor).toBe("default");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("07-pause-guide-kbm.png");

    const pauseXboxSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");

      actions["setGamepadMode"]?.(true);
      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });
    expect(pauseXboxSnapshot.state?.["isPaused"]).toBe(true);
    expect(pauseXboxSnapshot.cursor).toBe("default");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("08-pause-guide-xbox.png");

    // 7b. Interactive 5-Tab Pause Armory Codex Book (Equipment tab + close cleanly)
    const codexSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      if (!actions) throw new Error("Game debug actions missing");

      actions["openAmmonomicon"]?.("equipment");
      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });
    expect(codexSnapshot.state?.["ammonomiconOpen"]).toBe(true);
    expect(codexSnapshot.cursor).toBe("default");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("11-pause-armory-codex.png");

    const afterCodexClose = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      actions?.["closeAmmonomicon"]?.();
      actions?.["setPaused"]?.(false);
      return dbg.getState();
    });
    expect(afterCodexClose?.["ammonomiconOpen"]).toBe(false);
    expect(afterCodexClose?.["phase"]).toBe("playing");

    // Verify 5-Chamber transition (Chamber 5 — The Foundry / Iron Wyrm)
    const chamber5State = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      actions?.["setChamber"]?.(5);
      return dbg.getState();
    });
    expect(chamber5State?.["chamber"]).toBe(5);
    expect(chamber5State?.["bossEncounter"]).toBe("high-dragun");

    // 8. Authentic YOU DIED Ledger (also verify Victory state cleanly)
    const victorySnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      dbg.invoke("triggerVictory");
      return dbg.getState();
    });
    expect(victorySnapshot?.["isVictory"]).toBe(true);
    await waitForAnimationFrames(page, 2);

    const gameOverSnapshot = await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      if (!dbg) throw new Error("Debug bridge missing");
      const actions = dbg.getActive()?.actions;
      actions?.["triggerGameOver"]?.("King Cartridge");
      return {
        state: dbg.getState(),
        cursor: document.querySelector("canvas")?.style.cursor ?? null,
      };
    });
    expect(gameOverSnapshot.state?.["isGameOver"]).toBe(true);
    expect(gameOverSnapshot.cursor).toBe("default");
    await waitForAnimationFrames(page, 3);
    await expect(page).toHaveScreenshot("09-gameover-summary.png");

    // Live Enter on Game Over retries cleanly into Chamber 1 playing
    await pressKeyHeld(page, "Enter");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["phase"] === "playing",
      undefined,
      { timeout: 5_000 },
    );

    const afterRetry = await page.evaluate(() => window.__GAME_DEBUG__?.getState() ?? null);
    expect(afterRetry?.["isGameOver"]).toBe(false);
    expect(afterRetry?.["chamber"]).toBe(1);
    expect(afterRetry?.["roomKind"]).toBe("entry");
    expect(afterRetry?.["halfHearts"]).toBe(6);

    // Live Escape opens Pause -> Return to Launcher cleans up scene, debug handle & cursor
    await pressKeyHeld(page, "Escape");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["isPaused"] === true,
      undefined,
      { timeout: 5_000 },
    );
    await waitForAnimationFrames(page, 2);
    await returnToLauncherFromPause(page);

    const afterReturn = await page.evaluate(() => ({
      scene: window.__GAME_DEBUG__?.getScene() ?? null,
      active: window.__GAME_DEBUG__?.getActive() ?? null,
      cursor: document.querySelector("canvas")?.style.cursor ?? null,
    }));
    expect(afterReturn.scene).toBe("launcher");
    expect(afterReturn.active).toBeNull();
    expect(afterReturn.cursor).toBe("default");

    errors.assertNoErrors();
  });
});
