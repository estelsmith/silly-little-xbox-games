import { afterAll, describe, expect, it, vi } from "vitest";

describe("yielding to the event loop between tests", () => {
  const realSetTimeout = globalThis.setTimeout;
  let firedAfterPlainTest = false;
  let firedAfterFakeTimers = false;

  afterAll(() => {
    vi.useRealTimers();
  });

  it("queues a task that cannot run while the test is running", () => {
    realSetTimeout(() => {
      firedAfterPlainTest = true;
    }, 0);
    expect(firedAfterPlainTest).toBe(false);
  });

  it("has run that task before the next test, and queues one under fake timers", () => {
    expect(firedAfterPlainTest).toBe(true);
    vi.useFakeTimers();
    realSetTimeout(() => {
      firedAfterFakeTimers = true;
    }, 0);
  });

  it("still yields when a test leaves fake timers installed", () => {
    expect(firedAfterFakeTimers).toBe(true);
  });
});
