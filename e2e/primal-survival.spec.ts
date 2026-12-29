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

// Headless Chromium renders this scene in software: one screenshot takes ~2.6 s and Playwright needs two
const SLOW_SCREENSHOT = { timeout: 20_000 } as const;

test.describe("Primal Survival (3D Babylon.js)", () => {
  test("launches from launcher, exercises live controls, captures deterministic 3D/HUD/taming/mount/night/codex/pause/ascension frames & returns to launcher", async ({
    page,
  }) => {
    test.setTimeout(480_000);
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Select Card 12 (Primal Survival, index 11 in 3-column scrollable grid) and launch
    await launchLauncherCard(page, 11, "primal-survival", 3);

    const babylonCanvas = page.locator(
      'canvas[data-game-runtime="babylon"][data-game-id="primal-survival"]',
    );
    await expect(babylonCanvas).toBeVisible();
    const box = await babylonCanvas.boundingBox();
    expect(box?.width).toBe(1280);
    expect(box?.height).toBe(720);

    // Wait for progressive loading + all 41 compiled 3D .glb models + shader warmup to finish
    await page.waitForFunction(
      () => {
        const state = window.__GAME_DEBUG__?.getState();
        return state?.["loading"] === false && state["modelsReady"] === true;
      },
      undefined,
      { timeout: 45_000 },
    );
    await expect(page.locator('[data-overlay="loading"]')).toBeHidden();
    await waitForAnimationFrames(page, 2);

    const initialMetrics = await page.evaluate(() => {
      const state = window.__GAME_DEBUG__?.getState();
      return {
        loading: Boolean(state?.["loading"]),
        coldLoadMs: state?.["coldLoadMs"] ?? null,
        loadedModels: Number(state?.["loadedModels"] ?? 0),
        totalModels: Number(state?.["totalModels"] ?? 0),
        dinosRigged: Number(state?.["dinosRigged"] ?? 0),
        activeLights: Number(state?.["activeLights"] ?? 99),
        audioTotalClips: Number(state?.["audioTotalClips"] ?? 0),
        drawCalls: Number(state?.["drawCalls"] ?? 0),
        activeMeshCount: Number(state?.["activeMeshCount"] ?? 0),
        meshCount: Number(state?.["meshCount"] ?? 0),
        materialCount: Number(state?.["materialCount"] ?? 0),
        hasShadowGenerator: Boolean(state?.["hasShadowGenerator"]),
      };
    });
    expect(initialMetrics.loading).toBe(false);
    expect(initialMetrics.coldLoadMs).not.toBeNull();
    expect(initialMetrics.loadedModels).toBe(41);
    expect(initialMetrics.totalModels).toBe(41);
    expect(initialMetrics.dinosRigged).toBeGreaterThan(0);
    expect(initialMetrics.activeLights).toBeLessThanOrEqual(4);
    expect(initialMetrics.audioTotalClips).toBe(89);
    expect(initialMetrics.drawCalls).toBeGreaterThan(0);
    expect(initialMetrics.activeMeshCount).toBeGreaterThan(0);
    expect(initialMetrics.meshCount).toBeGreaterThan(0);
    expect(initialMetrics.materialCount).toBeGreaterThan(0);
    expect(initialMetrics.hasShadowGenerator).toBe(true);

    // 1. Title screen over sunlit South Beach vista with palms & glowing Alien Obelisk
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToasts"]?.();
    });
    await waitForAnimationFrames(page, 2);
    await expect(page.locator('[data-overlay="title"]')).toBeVisible();
    await expect(page.locator('[data-title-option="0"]')).toBeVisible();
    await expect(page).toHaveScreenshot("01-title.png", SLOW_SCREENSHOT);

    // Live keyboard transitions: start game -> move -> cycle hotbar -> Codex open/close -> Pause open/close
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["setInputMode"]?.(null);
      dbg?.invoke("freezeSim", false);
    });
    await waitForAnimationFrames(page, 2);

    await pressKeyHeld(page, "Enter");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["mode"] === "playing",
      undefined,
      { timeout: 5_000 },
    );
    await waitForAnimationFrames(page, 2);

    // Walk forward live with KeyW and verify position updates
    const startPlayer = await page.evaluate(
      () =>
        window.__GAME_DEBUG__?.getState()?.["player"] as
          { readonly x?: number; readonly z?: number } | undefined,
    );
    await pressKeyHeld(page, "KeyW", 5);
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

    // Cycle 7-slot hotbar live with KeyF
    const slotBefore = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["selectedSlot"] ?? 0),
    );
    await pressKeyHeld(page, "KeyF");
    await waitForAnimationFrames(page, 2);
    const slotAfter = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["selectedSlot"] ?? 0),
    );
    expect(slotAfter).toBe((slotBefore + 1) % 7);

    // Open Codex menu live with KeyB, verify overlay visible, then close with Backspace
    await pressKeyHeld(page, "KeyB");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["activeOverlay"] === "codex",
      undefined,
      { timeout: 5_000 },
    );
    await expect(page.locator('[data-overlay="codex"]')).toBeVisible();
    await pressKeyHeld(page, "Backspace");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["activeOverlay"] === "none",
      undefined,
      { timeout: 5_000 },
    );

    // Open Pause live with Escape and resume with Escape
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

    // Live South Beach palm punch (bare hands / bloody knuckles -2 HP + Thatch/Wood harvest)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["resetRun"]?.();
      dbg?.getActive()?.actions?.["selectSlot"]?.(0);
      dbg?.getActive()?.actions?.["clearToasts"]?.();
      dbg?.getActive()?.actions?.["setPose"]?.(13.0, null, -56.4, 0, 0.05);
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 2);
    const readPlayerHp = async (): Promise<number> =>
      page.evaluate(() => {
        const player = window.__GAME_DEBUG__?.getState()?.["player"] as
          { readonly hp?: number } | undefined;
        return player?.hp ?? 100;
      });
    const hpBeforePunch = await readPlayerHp();
    const punchOnce = async (): Promise<void> => {
      await page.mouse.down({ button: "left" });
      await waitForAnimationFrames(page, 1);
      await page.evaluate(() => {
        window.__GAME_DEBUG__?.invoke("stepFrame");
      });
      await page.mouse.up({ button: "left" });
      await waitForAnimationFrames(page, 1);
    };
    await page.mouse.move(640, 360);
    await punchOnce();
    let hpAfterPunch = await readPlayerHp();
    if (hpAfterPunch === hpBeforePunch) {
      // First click latched pointer-lock; second click delivers the bare-hand punch
      await punchOnce();
      hpAfterPunch = await readPlayerHp();
    }
    expect(hpAfterPunch).toBe(hpBeforePunch - 2);
    await expect(page.locator('[data-hud="playing"]')).toContainText("Bruised knuckles -2 HP!");
    await expect(page.locator('[data-hud="playing"]')).toContainText("+3 Thatch");
    await expect(page.locator('[data-hud="playing"]')).toContainText("+1 Wood");

    // 2. Active 1st-person daytime gameplay: beach/jungle vista, Stone Pick + wrist codex, vitals, hotbar & Dino Scan
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["resetRun"]?.();
      dbg?.getActive()?.actions?.["grantStarterKit"]?.();
      dbg?.getActive()?.actions?.["setTime"]?.(540);
      dbg?.getActive()?.actions?.["setPose"]?.(0, null, -64, 0, 0.03);
      dbg?.getActive()?.actions?.["spawnDino"]?.("parasaur", 0, -54.5, false, false);
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToasts"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 2);
    await expect(page.locator('[data-hud="playing"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="vitals"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="hotbar"]')).toBeVisible();
    await expect(page.locator("[data-hotbar-slot]")).toHaveCount(7);
    await expect(page.locator('[data-hud-field="dino-scan"]')).toBeVisible();
    const scanState = await page.evaluate(
      () => window.__GAME_DEBUG__?.getState()?.["focusedDinoId"] ?? null,
    );
    expect(scanState).not.toBeNull();
    await expect(page).toHaveScreenshot("02-beach-scan.png", SLOW_SCREENSHOT);

    // 3. Knocked-out dinosaur taming scene (unconscious dino + purple sleep cue + taming bracket)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["resetRun"]?.();
      dbg?.getActive()?.actions?.["setupTameScene"]?.("parasaur");
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToasts"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 2);
    await expect(page.locator('[data-hud-field="dino-scan"]')).toBeVisible();
    await expect(page.locator('[data-hud-field="dino-scan"]')).toContainText("UNCONSCIOUS");
    await expect(page.locator('[data-hud-field="dino-scan"]')).toContainText("TE");
    await expect(page).toHaveScreenshot("03-taming-ko.png", SLOW_SCREENSHOT);

    // 4. Mounted dinosaur 3rd-person chase camera with rider silhouette & Mount Vitals HUD
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["resetRun"]?.();
      dbg?.getActive()?.actions?.["setupMountedScene"]?.("trike");
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToasts"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 2);
    await expect(page.locator('[data-hud-field="mount-vitals"]')).toBeVisible();
    const mountedId = await page.evaluate(
      () => window.__GAME_DEBUG__?.getState()?.["mountedDinoId"] ?? null,
    );
    expect(mountedId).not.toBeNull();
    await expect(page).toHaveScreenshot("04-mounted-chase.png", SLOW_SCREENSHOT);

    // 5. Nighttime campfire, Thatch Hut & glowing Obelisk / Supply Beacon
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["resetRun"]?.();
      dbg?.getActive()?.actions?.["setupNightCampScene"]?.();
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToasts"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 2);
    const nightMetrics = await page.evaluate(() => {
      const state = window.__GAME_DEBUG__?.getState();
      return {
        dayPhase: state?.["dayPhase"],
        activeLights: Number(state?.["activeLights"] ?? 99),
      };
    });
    expect(nightMetrics.dayPhase).toBe("night");
    expect(nightMetrics.activeLights).toBeLessThanOrEqual(4);
    await expect(page).toHaveScreenshot("05-night-campfire.png", SLOW_SCREENSHOT);

    // 6. Holographic Codex Crafting & Blueprints menu
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["resetRun"]?.();
      dbg?.getActive()?.actions?.["grantStarterKit"]?.();
      dbg?.getActive()?.actions?.["setTime"]?.(570);
      dbg?.getActive()?.actions?.["setPose"]?.(0, null, -64, 0, 0.03);
      dbg?.getActive()?.actions?.["openCodex"]?.("craft");
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToasts"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 2);
    await expect(page.locator('[data-overlay="codex"]')).toBeVisible();
    await expect(page.locator('[data-codex-tab="craft"]')).toBeVisible();
    await expect(page.locator('[data-codex-field="stats"]')).toBeVisible();
    await expect(page.locator('[data-codex-item="0"]')).toBeVisible();
    await expect(page).toHaveScreenshot("06-codex-craft.png", SLOW_SCREENSHOT);

    // Verify 2D Island Map tab renders coastline & markers cleanly
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["openCodex"]?.("island");
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 2);
    await expect(page.locator('[data-island-map="true"]')).toBeVisible();

    // 7. Pause overlay in Keyboard & Mouse glyph mode (0 Xbox glyphs, >0 PC keycaps)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["closeCodex"]?.();
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["setPaused"]?.(true);
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToasts"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 2);
    await expect(page.locator('[data-overlay="paused"]')).toBeVisible();
    await expect(page.locator('[data-pause-action="toggle-audio"]')).toBeVisible();
    await expect(
      page.locator('[data-pause-controls-card="true"] [data-input-mode="keyboard-mouse"]'),
    ).toBeVisible();
    await expect(
      page.locator('[data-pause-controls-card="true"] img[data-xbox-glyph]'),
    ).toHaveCount(0);
    const kbmKeycapCount = await page
      .locator('[data-pause-controls-card="true"] .primal-keycap')
      .count();
    expect(kbmKeycapCount).toBeGreaterThan(0);
    await expect(page).toHaveScreenshot("07-pause-kbm.png", SLOW_SCREENSHOT);

    // Verify Pause Audio Mute toggle works cleanly and restore unmuted state
    await page.locator('[data-pause-action="toggle-audio"]').click();
    await waitForAnimationFrames(page, 2);
    expect(
      await page.evaluate(() => Boolean(window.__GAME_DEBUG__?.getState()?.["audioMuted"])),
    ).toBe(true);
    await page.locator('[data-pause-action="toggle-audio"]').click();
    await waitForAnimationFrames(page, 2);
    expect(
      await page.evaluate(() => Boolean(window.__GAME_DEBUG__?.getState()?.["audioMuted"])),
    ).toBe(false);

    // 8. Pause overlay in Xbox controller glyph mode (>0 Xbox glyphs, 0 PC keycaps)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["setInputMode"]?.("xbox");
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 2);
    await expect(
      page.locator('[data-pause-controls-card="true"] [data-input-mode="xbox"]'),
    ).toBeVisible();
    const xboxGlyphCount = await page
      .locator('[data-pause-controls-card="true"] img[data-xbox-glyph]')
      .count();
    expect(xboxGlyphCount).toBeGreaterThan(0);
    await expect(page.locator('[data-pause-controls-card="true"] .primal-keycap')).toHaveCount(0);
    await expect(page).toHaveScreenshot("08-pause-xbox.png", SLOW_SCREENSHOT);

    // Verify weather, 3rd-person camera & Obelisk Alpha Rex Guardian boss encounter telemetry
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["setPaused"]?.(false);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["setWeather"]?.("rain");
      dbg?.getActive()?.actions?.["setCameraView"]?.("third-person");
      dbg?.getActive()?.actions?.["setPose"]?.(0, null, 44, 0, 0.12);
      dbg?.getActive()?.actions?.["summonBoss"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 3);
    const bossWeatherMetrics = await page.evaluate(() => {
      const state = window.__GAME_DEBUG__?.getState();
      return {
        weather: state?.["weather"],
        cameraView: state?.["cameraView"],
        bossActive: Boolean(state?.["bossActive"]),
        activeLights: Number(state?.["activeLights"] ?? 99),
      };
    });
    expect(bossWeatherMetrics.weather).toBe("rain");
    expect(bossWeatherMetrics.cameraView).toBe("third-person");
    expect(bossWeatherMetrics.bossActive).toBe(true);
    expect(bossWeatherMetrics.activeLights).toBeLessThanOrEqual(4);
    await expect(page.locator('[data-hud-field="boss-bar"]')).toBeVisible();

    // Verify 95% parity expansion flows: Underwater swim, Pteranodon flight, Whistle Wheel & Container Transfer
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["resetRun"]?.();
      dbg?.getActive()?.actions?.["setupUnderwaterScene"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 2);
    const underwaterMetrics = await page.evaluate(() => {
      const state = window.__GAME_DEBUG__?.getState();
      const player = state?.["player"] as { readonly underwater?: boolean } | undefined;
      return {
        underwater: Boolean(player?.underwater),
        underwaterVisual: Boolean(state?.["underwaterVisual"]),
        activeLights: Number(state?.["activeLights"] ?? 99),
      };
    });
    expect(underwaterMetrics.underwater).toBe(true);
    expect(underwaterMetrics.underwaterVisual).toBe(true);
    expect(underwaterMetrics.activeLights).toBeLessThanOrEqual(4);

    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["resetRun"]?.();
      dbg?.getActive()?.actions?.["setupFlightScene"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 2);
    await expect(page.locator('[data-hud-field="mount-vitals"]')).toBeVisible();
    const flightMetrics = await page.evaluate(() => {
      const state = window.__GAME_DEBUG__?.getState();
      return {
        mountedDinoId: state?.["mountedDinoId"] ?? null,
        activeLights: Number(state?.["activeLights"] ?? 99),
      };
    });
    expect(flightMetrics.mountedDinoId).not.toBeNull();
    expect(flightMetrics.activeLights).toBeLessThanOrEqual(4);

    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["resetRun"]?.();
      dbg?.getActive()?.actions?.["setupWhistleWheelScene"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 2);
    await expect(page.locator('[data-overlay="whistle-wheel"]')).toBeVisible();
    await expect(page.locator("[data-whistle-sector]")).toHaveCount(7);

    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["resetRun"]?.();
      dbg?.getActive()?.actions?.["setupContainerScene"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 2);
    await expect(page.locator('[data-overlay="codex"]')).toBeVisible();
    await expect(page.locator('[data-container-column="player"]')).toBeVisible();
    await expect(page.locator('[data-container-column="center"]')).toBeVisible();
    await expect(page.locator('[data-container-column="container"]')).toBeVisible();
    const containerMetrics = await page.evaluate(() => {
      const state = window.__GAME_DEBUG__?.getState();
      return {
        codexTab: state?.["codexTab"],
        activeContainerId: state?.["activeContainerId"] ?? null,
        discoveredJournals: Number(state?.["discoveredJournals"] ?? 0),
      };
    });
    expect(containerMetrics.codexTab).toBe("container");
    expect(containerMetrics.activeContainerId).not.toBeNull();
    expect(containerMetrics.discoveredJournals).toBeGreaterThanOrEqual(1);

    // Verify Engrams ("blueprints") 4-column straight-down grid navigation (0 -> 4, Right -> 5, Down -> 9)
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", false);
      dbg?.getActive()?.actions?.["openCodex"]?.("blueprints");
    });
    await waitForAnimationFrames(page, 2);
    expect(
      await page.evaluate(() =>
        Number(window.__GAME_DEBUG__?.getState()?.["codexSelection"] ?? -1),
      ),
    ).toBe(0);
    await pressKeyHeld(page, "ArrowDown");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["codexSelection"] === 4,
      undefined,
      { timeout: 5_000 },
    );
    await pressKeyHeld(page, "ArrowRight");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["codexSelection"] === 5,
      undefined,
      { timeout: 5_000 },
    );
    await pressKeyHeld(page, "ArrowDown");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["codexSelection"] === 9,
      undefined,
      { timeout: 5_000 },
    );

    // Verify 2-step Untame / Release dino flow in Tribe Dinos tab decrements liveTamedDinos cleanly
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.getActive()?.actions?.["spawnDino"]?.("parasaur", 0, -56, false, true);
      dbg?.getActive()?.actions?.["openCodex"]?.("dinos");
    });
    await waitForAnimationFrames(page, 2);
    const tamedBeforeUntame = await page.evaluate(() =>
      Number(window.__GAME_DEBUG__?.getState()?.["liveTamedDinos"] ?? 0),
    );
    expect(tamedBeforeUntame).toBeGreaterThanOrEqual(1);
    const unclaimBtn = page.locator('[data-dino-action="unclaim"]').first();
    await expect(unclaimBtn).toBeVisible();
    await expect(unclaimBtn).toHaveAttribute("data-dino-armed", "false");
    await unclaimBtn.click();
    await waitForAnimationFrames(page, 2);
    await expect(unclaimBtn).toHaveAttribute("data-dino-armed", "true");
    expect(
      await page.evaluate(() => Number(window.__GAME_DEBUG__?.getState()?.["liveTamedDinos"] ?? 0)),
    ).toBe(tamedBeforeUntame);
    await unclaimBtn.click();
    await page.waitForFunction(
      (expected) => window.__GAME_DEBUG__?.getState()?.["liveTamedDinos"] === expected,
      tamedBeforeUntame - 1,
      { timeout: 5_000 },
    );

    // 9. Obelisk Ascension victory overlay
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setInputMode"]?.("keyboard-mouse");
      dbg?.getActive()?.actions?.["resetRun"]?.();
      dbg?.getActive()?.actions?.["setPaused"]?.(false);
      dbg?.getActive()?.actions?.["setWeather"]?.("clear");
      dbg?.getActive()?.actions?.["setCameraView"]?.("first-person");
      dbg?.getActive()?.actions?.["teleport"]?.("obelisk");
      dbg?.getActive()?.actions?.["triggerAscension"]?.();
      dbg?.getActive()?.actions?.["resetVisualPhase"]?.();
      dbg?.getActive()?.actions?.["clearToasts"]?.();
      dbg?.invoke("stepFrame");
    });
    await waitForAnimationFrames(page, 2);
    await expect(page.locator('[data-overlay="ascended"]')).toBeVisible();
    await expect(page.locator('[data-ascend-field="rank"]')).toBeVisible();
    await expect(page.locator('[data-ascend-action="continue"]')).toBeVisible();
    await expect(page.locator('[data-ascend-action="launcher"]')).toBeVisible();
    await expect(page).toHaveScreenshot("09-ascension.png", SLOW_SCREENSHOT);

    // Clean exit back to Launcher via Ascension button -> verify Babylon runtime disposed & launcher responsive
    await page.locator('[data-ascend-action="launcher"]').click();
    await waitForScene(page, "launcher");
    await page.waitForFunction(() => window.__GAME_DEBUG__?.getActive() === null, undefined, {
      timeout: 5_000,
    });
    await expect(babylonCanvas).toHaveCount(0);

    // Verify Excalibur Launcher stays responsive after returning
    await pressKeyHeld(page, "ArrowUp");
    await waitForAnimationFrames(page, 3);

    errors.assertNoErrors();
  });
});
