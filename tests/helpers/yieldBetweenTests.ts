/**
 * Vitest setup file. Synchronous tests run back to back without ever returning to the event loop,
 * so a long suite cannot read the runner's replies. After 60 seconds Vitest then fails the whole
 * run with `Timeout calling "onTaskUpdate"`, even though every test passed. Slow CI machines reach
 * that first. One macrotask after each test lets the replies through.
 */
import { afterEach } from "vitest";

// Held from before any test can install fake timers.
const realSetTimeout = globalThis.setTimeout;

afterEach(async () => {
  await new Promise<void>((resolve) => {
    realSetTimeout(resolve, 0);
  });
});
