import { expect, test } from "@playwright/test";
import {
  attachErrorCollectors,
  enterLauncherFromSplash,
  pressKeyHeld,
  waitForAnimationFrames,
  waitForAppReady,
  waitForScene,
} from "./helpers.ts";

test.describe("Xbox WebView2 Performance Verification Suite", () => {
  test("launches via hidden LB+RB chord (Shift+F) on Launcher and aborts cleanly back to Launcher", async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    // Hold Shift (bumperLeft) + press F (bumperRight) to trigger the hidden perf suite
    await page.keyboard.down("ShiftLeft");
    await page.keyboard.down("KeyF");
    await waitForAnimationFrames(page, 3);
    await page.keyboard.up("KeyF");
    await page.keyboard.up("ShiftLeft");

    await waitForScene(page, "__perf-suite__");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getActive()?.gameId === "__perf-suite__",
      undefined,
      { timeout: 15_000 },
    );

    const overlay = page.locator('[data-perf-suite-overlay="true"]');
    await expect(overlay).toBeVisible();

    // Escape / B cleanly aborts and returns to Launcher
    await pressKeyHeld(page, "Escape");
    await waitForScene(page, "launcher");
    await expect(overlay).toHaveCount(0);

    errors.assertNoErrors();
  });

  test("completes fastMode full suite + details toggle + VRAM stress probe and reports real WebGL2 telemetry", async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);
    await waitForAppReady(page);
    await enterLauncherFromSplash(page);

    await page.evaluate(async () => {
      await window.__GAME_DEBUG__?.launchPerfSuite?.({ fastMode: true });
    });
    await waitForScene(page, "__perf-suite__");

    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["phase"] === "done",
      undefined,
      { timeout: 45_000 },
    );

    const report = await page.evaluate(() => {
      const state = window.__GAME_DEBUG__?.getState();
      return state?.["report"] as {
        readonly capabilities: {
          readonly renderer: string;
          readonly backingWidth: number;
          readonly backingHeight: number;
          readonly detectedRefreshHz: number;
        };
        readonly sections: readonly { readonly id: string; readonly steps: readonly unknown[] }[];
      } | null;
    });

    expect(report).not.toBeNull();
    expect(report?.capabilities.backingWidth).toBeGreaterThanOrEqual(1280);
    expect(report?.capabilities.backingHeight).toBeGreaterThanOrEqual(720);
    expect(report?.capabilities.detectedRefreshHz).toBeGreaterThanOrEqual(24);
    expect(report?.sections.map((s) => s.id)).toEqual([
      "cpu",
      "drawCalls",
      "triangles",
      "lighting",
      "postFx",
      "combined",
      "canvas2d",
    ]);

    const scorecard = page.locator('[data-perf-suite-report="true"]');
    await expect(scorecard).toBeVisible();
    await expect(scorecard).toContainText("XBOX WEBVIEW2 PERFORMANCE SUITE");

    // Toggle to detailed page 2/2 with KeyF (RB)
    await pressKeyHeld(page, "KeyF");
    await page.waitForFunction(
      () => window.__GAME_DEBUG__?.getState()?.["page"] === "details",
      undefined,
      { timeout: 5_000 },
    );

    // Run optional VRAM stress probe with KeyX (Xbox X)
    await pressKeyHeld(page, "KeyX");
    await page.waitForFunction(
      () => {
        const state = window.__GAME_DEBUG__?.getState();
        const rep = state?.["report"] as { readonly runMode?: string } | null | undefined;
        return state?.["phase"] === "done" && rep?.runMode === "vram";
      },
      undefined,
      { timeout: 30_000 },
    );

    const vramMaxMb = await page.evaluate(() => {
      const rep = window.__GAME_DEBUG__?.getState()?.["report"] as {
        readonly vramCheckpoint?: { readonly maxPassedMb?: number };
      } | null;
      return rep?.vramCheckpoint?.maxPassedMb ?? 0;
    });
    expect(vramMaxMb).toBeGreaterThanOrEqual(32);

    // Return to launcher cleanly
    await pressKeyHeld(page, "Escape");
    await waitForScene(page, "launcher");
    await expect(scorecard).toHaveCount(0);

    errors.assertNoErrors();
  });
});
