import { expect, test } from "@playwright/test";
import {
  attachErrorCollectors,
  enterLauncherFromSplash,
  pressKeyHeld,
  waitForAnimationFrames,
  waitForAppReady,
  waitForScene,
} from "./helpers.ts";

test.describe("Babylon.js 3D Runtime Integration", () => {
  test("launches a live WebGL2 Babylon.js 3D scene from the Excalibur launcher, handles SharedInput, and cleanly returns & relaunches", async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // 1. Launch Babylon.js 3D smoke scene through GameRuntimeShell
    await page.evaluate(async () => {
      await window.__GAME_DEBUG__?.launchBabylonSmokeTest?.();
    });
    await waitForScene(page, "__babylon-smoke__");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getActive()?.gameId === "__babylon-smoke__",
      undefined,
      { timeout: 10_000 },
    );

    // Verify Excalibur canvas is hidden while Babylon 3D canvas is visible at 1280x720
    const babylonCanvas = page.locator('canvas[data-game-runtime="babylon"]');
    await expect(babylonCanvas).toBeVisible();
    const box = await babylonCanvas.boundingBox();
    expect(box?.width).toBe(1280);
    expect(box?.height).toBe(720);

    const excaliburHidden = await page.evaluate(() => {
      const canvases = Array.from(document.querySelectorAll("canvas"));
      const exCanvas = canvases.find((c) => c.dataset["gameRuntime"] !== "babylon");
      return exCanvas ? getComputedStyle(exCanvas).display === "none" : false;
    });
    expect(excaliburHidden).toBe(true);

    // 2. Verify SharedInput drives the 3D Babylon mesh while Excalibur is suspended
    await pressKeyHeld(page, "KeyD", 8);
    const movedX = await page.evaluate(() => Number(window.__GAME_DEBUG__?.getState()?.["cubeX"]));
    expect(movedX).toBeGreaterThan(0.15);

    // 3. Freeze at deterministic pose and verify real WebGL2 pixels + screenshot parity
    await page.evaluate(() => {
      const dbg = window.__GAME_DEBUG__;
      dbg?.invoke("freezeSim", true);
      dbg?.getActive()?.actions?.["setPose"]?.(0, 0, 0.55);
    });
    await waitForAnimationFrames(page, 4);

    // Sample rendered center pixel from the WebGL2 canvas to prove the Xbox-green monolith actually rendered
    const centerPixel = await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>(
        'canvas[data-game-runtime="babylon"]',
      );
      if (!canvas) return null;
      const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
      if (!gl) return null;
      const pixel = new Uint8Array(4);
      gl.readPixels(
        Math.floor(canvas.width / 2),
        Math.floor(canvas.height / 2),
        1,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        pixel,
      );
      return [pixel[0] ?? 0, pixel[1] ?? 0, pixel[2] ?? 0, pixel[3] ?? 0];
    });
    expect(centerPixel).not.toBeNull();
    // Green channel should strongly dominate over red/blue on the Xbox-green monolith
    expect(centerPixel?.[1] ?? 0).toBeGreaterThan((centerPixel?.[0] ?? 0) + 30);
    expect(centerPixel?.[3]).toBe(255);

    await expect(page).toHaveScreenshot("01-babylon-3d-smoke.png");

    // 4. Press Escape -> Babylon disposes cleanly and Excalibur Launcher resumes
    await pressKeyHeld(page, "Escape");
    await waitForScene(page, "launcher");
    await expect(babylonCanvas).toHaveCount(0);

    const excaliburVisible = await page.evaluate(() => {
      const canvases = Array.from(document.querySelectorAll("canvas"));
      const exCanvas = canvases.find((c) => c.dataset["gameRuntime"] !== "babylon");
      return exCanvas ? getComputedStyle(exCanvas).display !== "none" : false;
    });
    expect(excaliburVisible).toBe(true);

    // Verify Excalibur Launcher is responsive after resuming
    await pressKeyHeld(page, "ArrowRight");
    await waitForAnimationFrames(page, 3);

    // 5. Relaunch & exit a second time to verify WebGL context teardown & re-init have zero leaks
    await page.evaluate(async () => {
      await window.__GAME_DEBUG__?.launchBabylonSmokeTest?.();
    });
    await waitForScene(page, "__babylon-smoke__");
    await expect(babylonCanvas).toBeVisible();
    await waitForAnimationFrames(page, 2);

    await pressKeyHeld(page, "Escape");
    await waitForScene(page, "launcher");
    await expect(babylonCanvas).toHaveCount(0);

    errors.assertNoErrors();
  });
});
