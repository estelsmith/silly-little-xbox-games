import { readFileSync } from "node:fs";
import { expect, type Locator, type Page } from "@playwright/test";

let cachedRegistryGameIds: readonly string[] | null = null;

function readRegisteredGameIds(): readonly string[] {
  if (cachedRegistryGameIds) {
    return cachedRegistryGameIds;
  }
  const registrySource = readFileSync(new URL("../src/games/registry.ts", import.meta.url), "utf8");
  const ids = [...registrySource.matchAll(/^\s+id:\s*"([^"]+)"/gm)]
    .map((match) => match[1])
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  if (ids.length === 0) {
    throw new Error("Failed to resolve game IDs from src/games/registry.ts");
  }
  cachedRegistryGameIds = ids;
  return ids;
}

export function getGameCardIndex(gameId: string): number {
  const index = readRegisteredGameIds().indexOf(gameId);
  if (index < 0) {
    throw new Error(`Game "${gameId}" not found in src/games/registry.ts`);
  }
  return index;
}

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

export async function waitForAnimationFrames(page: Page, count = 2): Promise<void> {
  await page.evaluate(
    (frames) =>
      new Promise<void>((resolve) => {
        let remaining = frames;
        const tick = (): void => {
          remaining -= 1;
          if (remaining <= 0) {
            resolve();
          } else {
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      }),
    count,
  );
}

export async function waitForScene(page: Page, sceneKey: string, timeout = 15_000): Promise<void> {
  await page.waitForFunction(
    (expected) => window.__GAME_DEBUG__?.getScene() === expected,
    sceneKey,
    { timeout },
  );
  await waitForAnimationFrames(page, 2);
}

export async function waitForAppReady(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.locator("canvas")).toBeVisible();
  await waitForScene(page, "splash");
}

export async function pressKeyHeld(page: Page, key: string, frames = 2): Promise<void> {
  await page.keyboard.down(key);
  await waitForAnimationFrames(page, frames);
  await page.keyboard.up(key);
}

async function clickCanvasAt(page: Page, x: number, y: number): Promise<void> {
  await page.mouse.move(x, y);
  await waitForAnimationFrames(page, 1);
  await page.mouse.down();
  await waitForAnimationFrames(page, 2);
  await page.mouse.up();
}

export async function enterLauncherFromSplash(page: Page): Promise<void> {
  await clickCanvasAt(page, 640, 360);
  await waitForScene(page, "launcher");
}

async function launchLauncherCard(
  page: Page,
  cardIndex: number,
  expectedGameId: string,
  columns = 3,
): Promise<void> {
  const row = Math.floor(cardIndex / columns);
  const col = cardIndex % columns;
  for (let r = 0; r < row; r += 1) {
    await pressKeyHeld(page, "ArrowDown");
    await waitForAnimationFrames(page, 2);
  }
  for (let c = 0; c < col; c += 1) {
    await pressKeyHeld(page, "ArrowRight");
    await waitForAnimationFrames(page, 2);
  }
  await pressKeyHeld(page, "Enter");
  await waitForScene(page, expectedGameId);
  await page.waitForFunction(
    (id) => window.__GAME_DEBUG__?.getActive()?.gameId === id,
    expectedGameId,
    { timeout: 15_000 },
  );
}

export async function launchGameById(page: Page, gameId: string, columns = 3): Promise<void> {
  await launchLauncherCard(page, getGameCardIndex(gameId), gameId, columns);
}

export async function waitForBabylonCanvas(page: Page, gameId: string): Promise<Locator> {
  const babylonCanvas = page.locator(
    `canvas[data-game-runtime="babylon"][data-game-id="${gameId}"]`,
  );
  await expect(babylonCanvas).toBeVisible();
  const box = await babylonCanvas.boundingBox();
  expect(box?.width).toBe(1280);
  expect(box?.height).toBe(720);
  return babylonCanvas;
}

export async function assertBabylonDisposed(page: Page, gameId: string): Promise<void> {
  await waitForScene(page, "launcher");
  await page.waitForFunction(() => window.__GAME_DEBUG__?.getActive() === null, undefined, {
    timeout: 5_000,
  });
  await expect(
    page.locator(`canvas[data-game-runtime="babylon"][data-game-id="${gameId}"]`),
  ).toHaveCount(0);
}

export async function returnToLauncherFromPause(page: Page): Promise<void> {
  await pressKeyHeld(page, "ArrowRight");
  await waitForAnimationFrames(page, 2);
  await pressKeyHeld(page, "Enter");
  await waitForScene(page, "launcher", 5_000);
  await page.waitForFunction(() => window.__GAME_DEBUG__?.getActive() === null, undefined, {
    timeout: 5_000,
  });
}
