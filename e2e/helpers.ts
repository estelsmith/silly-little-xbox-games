import { expect, type Page } from "@playwright/test";

export interface ErrorCollector {
  assertNoErrors(): void;
}

export function attachErrorCollectors(page: Page): ErrorCollector {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const failedResponses: string[] = [];

  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });

  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });

  page.on("response", (response) => {
    if (response.status() >= 400) {
      failedResponses.push(`${String(response.status())} ${response.url()}`);
    }
  });

  return {
    assertNoErrors(): void {
      expect(pageErrors, "Expected zero uncaught page errors").toEqual([]);
      expect(consoleErrors, "Expected zero console errors").toEqual([]);
      expect(failedResponses, "Expected zero HTTP 4xx/5xx responses").toEqual([]);
    },
  };
}

export async function waitForAppReady(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator("canvas")).toBeVisible();

  await page.waitForFunction(() => window.__GAME_DEBUG__ !== undefined, undefined, {
    timeout: 15_000,
  });

  // Wait for Excalibur's loader to finish transitioning to SplashScene.
  await page.waitForTimeout(1800);
}

export async function pressKeyHeld(page: Page, key: string, holdMs = 110): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(holdMs);
  await page.keyboard.up(key);
}

export async function clickCanvasAt(page: Page, x: number, y: number): Promise<void> {
  await page.mouse.move(x, y);
  await page.waitForTimeout(40);
  await page.mouse.down();
  await page.waitForTimeout(60);
  await page.mouse.up();
}

export async function enterLauncherFromSplash(page: Page): Promise<void> {
  await clickCanvasAt(page, 640, 360);
  await page.waitForTimeout(500);
}
