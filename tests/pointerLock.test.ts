import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PointerLockController, type PointerLockOptions } from "../src/shared/pointerLock.ts";
import { installFakeDom, type FakeDomHarness, type FakeElement } from "./helpers/fakeDom.ts";

describe("PointerLockController", () => {
  let dom: FakeDomHarness;
  let canvas: FakeElement;
  let playing: boolean;
  const onLatchChange = vi.fn();
  const onUnlockedByPlayer = vi.fn();
  const onBeforeAcquire = vi.fn();
  const onLocked = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    dom = installFakeDom();
    canvas = dom.doc.createElement("canvas");
    playing = true;
  });

  afterEach(() => {
    dom.restore();
  });

  function create(overrides: Partial<PointerLockOptions> = {}): PointerLockController {
    return new PointerLockController({
      canvas: canvas as unknown as HTMLCanvasElement,
      canAcquire: () => playing,
      onLatchChange,
      onBeforeAcquire,
      shouldPauseOnUnlock: () => playing,
      onUnlockedByPlayer,
      onLocked,
      ...overrides,
    });
  }

  function setLocked(locked: boolean): void {
    dom.doc.pointerLockElement = locked ? canvas : null;
    dom.doc.dispatch("pointerlockchange");
  }

  async function flush(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
  }

  it("latches the acquiring press before requesting the lock on click", () => {
    const lock = create();
    canvas.dispatch("mousedown", { button: 0 });
    expect(onBeforeAcquire).toHaveBeenCalledTimes(1);
    expect(onLatchChange.mock.calls).toEqual([[true]]);
    expect(canvas.requestPointerLock).not.toHaveBeenCalled();

    canvas.dispatch("click", { button: 0 });
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1);
    setLocked(true);
    expect(lock.isLocked()).toBe(true);
    expect(onLocked).toHaveBeenCalledTimes(1);

    // Firing while locked must not latch or request again
    onLatchChange.mockClear();
    canvas.dispatch("mousedown", { button: 0 });
    canvas.dispatch("click", { button: 0 });
    expect(onLatchChange).not.toHaveBeenCalled();
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1);
    lock.dispose();
  });

  it("ignores other buttons and clicks outside live gameplay", () => {
    const lock = create();
    canvas.dispatch("mousedown", { button: 2 });
    playing = false;
    canvas.dispatch("mousedown", { button: 0 });
    canvas.dispatch("click", { button: 0 });
    lock.request();
    expect(onBeforeAcquire).not.toHaveBeenCalled();
    expect(onLatchChange).not.toHaveBeenCalled();
    expect(canvas.requestPointerLock).not.toHaveBeenCalled();
    lock.dispose();
  });

  it("pauses when the player leaves the lock but not when the game releases it", () => {
    const lock = create();
    setLocked(true);
    setLocked(false);
    expect(onUnlockedByPlayer).toHaveBeenCalledTimes(1);

    setLocked(true);
    lock.release();
    expect(dom.doc.exitPointerLock).toHaveBeenCalledTimes(1);
    dom.doc.dispatch("pointerlockchange");
    expect(onUnlockedByPlayer).toHaveBeenCalledTimes(1);

    // A later Escape still pauses: the release flag does not leak into the next lock
    lock.request();
    setLocked(true);
    setLocked(false);
    expect(onUnlockedByPlayer).toHaveBeenCalledTimes(2);

    setLocked(true);
    playing = false;
    setLocked(false);
    expect(onUnlockedByPlayer).toHaveBeenCalledTimes(2);
    lock.dispose();
  });

  it.each([
    [
      "rejects",
      () => {
        canvas.requestPointerLock.mockImplementation(() => Promise.reject(new Error("cooldown")));
      },
    ],
    [
      "throws",
      () => {
        canvas.requestPointerLock.mockImplementation(() => {
          throw new Error("unsupported");
        });
      },
    ],
    [
      "reports pointerlockerror",
      () => {
        canvas.requestPointerLock.mockImplementation(() => {
          dom.doc.dispatch("pointerlockerror");
        });
      },
    ],
  ])("lets clicks through again when the browser %s", async (_name, refuse) => {
    const lock = create();
    refuse();
    canvas.dispatch("mousedown", { button: 0 });
    canvas.dispatch("click", { button: 0 });
    await flush();
    expect(onLatchChange).toHaveBeenLastCalledWith(false);

    // Still retries the lock, but no longer swallows the click
    onLatchChange.mockClear();
    canvas.dispatch("mousedown", { button: 0 });
    expect(onLatchChange).not.toHaveBeenCalled();
    canvas.requestPointerLock.mockImplementation(() => Promise.resolve());
    canvas.dispatch("click", { button: 0 });
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(2);
    await flush();
    canvas.dispatch("mousedown", { button: 0 });
    expect(onLatchChange).toHaveBeenLastCalledWith(true);
    lock.dispose();
  });

  it("gives the mouse back when the lock is granted after the player paused or left", async () => {
    const grants: (() => void)[] = [];
    canvas.requestPointerLock.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          grants.push(() => {
            setLocked(true);
            resolve();
          });
        }),
    );
    const lock = create();
    lock.request();
    playing = false;
    grants[0]?.();
    await flush();
    expect(dom.doc.exitPointerLock).toHaveBeenCalledTimes(1);
    expect(lock.isLocked()).toBe(false);
    dom.doc.dispatch("pointerlockchange");
    expect(onUnlockedByPlayer).not.toHaveBeenCalled();

    playing = true;
    lock.request();
    lock.dispose();
    grants[1]?.();
    await flush();
    expect(dom.doc.exitPointerLock).toHaveBeenCalledTimes(2);
    expect(dom.doc.pointerLockElement).toBeNull();
  });

  it.each(["event first", "promise first"])(
    "keeps a late lock while play is live but not accepting new requests (%s)",
    async (order) => {
      let wheelOpen = false;
      let grant = (): void => {};
      canvas.requestPointerLock.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            grant = resolve;
          }),
      );
      const lock = create({
        canAcquire: () => playing && !wheelOpen,
        shouldPauseOnUnlock: () => playing,
      });
      lock.request();
      wheelOpen = true;
      dom.doc.pointerLockElement = canvas;
      if (order === "event first") {
        dom.doc.dispatch("pointerlockchange");
      }
      grant();
      await flush();
      if (order === "promise first") {
        dom.doc.dispatch("pointerlockchange");
      }
      expect(lock.isLocked()).toBe(true);
      expect(onUnlockedByPlayer).not.toHaveBeenCalled();
      lock.dispose();
    },
  );

  it("does not pause for its own late release when the acquire event arrives afterwards", async () => {
    canvas.requestPointerLock.mockImplementation(() => {
      dom.doc.pointerLockElement = canvas;
      return Promise.resolve();
    });
    // Leaving the lock is asynchronous in browsers, so the acquire event still sees it held
    dom.doc.exitPointerLock.mockImplementation(() => {});
    const lock = create();
    lock.request();
    playing = false;
    await flush();
    expect(dom.doc.exitPointerLock).toHaveBeenCalledTimes(1);
    dom.doc.dispatch("pointerlockchange");
    playing = true;
    setLocked(false);
    expect(onUnlockedByPlayer).not.toHaveBeenCalled();
    lock.dispose();
  });

  it("latches once per attempt when asked, until the attempt resets", () => {
    const lock = create({ latchOncePerAttempt: true });
    canvas.dispatch("mousedown", { button: 0 });
    canvas.dispatch("click", { button: 0 });
    onLatchChange.mockClear();

    canvas.dispatch("mousedown", { button: 0 });
    canvas.dispatch("click", { button: 0 });
    expect(onLatchChange).not.toHaveBeenCalled();
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(2);

    lock.resetAttempt();
    canvas.dispatch("mousedown", { button: 0 });
    expect(onLatchChange).toHaveBeenLastCalledWith(true);
    lock.dispose();
  });

  it("reports mouse movement and stops listening after dispose", () => {
    const onMouseMove = vi.fn();
    const lock = create({ onMouseMove });
    dom.doc.dispatch("mousemove", { movementX: 4 });
    expect(onMouseMove).toHaveBeenLastCalledWith(expect.objectContaining({ movementX: 4 }), false);
    setLocked(true);
    dom.doc.dispatch("mousemove", { movementX: 5 });
    expect(onMouseMove).toHaveBeenLastCalledWith(expect.objectContaining({ movementX: 5 }), true);

    lock.dispose();
    lock.dispose();
    expect(dom.doc.pointerLockElement).toBeNull();
    expect(onUnlockedByPlayer).not.toHaveBeenCalled();
    dom.doc.dispatch("mousemove", { movementX: 6 });
    canvas.dispatch("click", { button: 0 });
    expect(onMouseMove).toHaveBeenCalledTimes(2);
    expect(canvas.requestPointerLock).not.toHaveBeenCalled();
  });

  it("leaves canvas clicks to the game when bindCanvasClicks is false", () => {
    const lock = create({ bindCanvasClicks: false });
    canvas.dispatch("mousedown", { button: 0 });
    canvas.dispatch("click", { button: 0 });
    expect(canvas.requestPointerLock).not.toHaveBeenCalled();
    lock.request();
    expect(onLatchChange).toHaveBeenLastCalledWith(true);
    expect(canvas.requestPointerLock).toHaveBeenCalledTimes(1);
    lock.dispose();
  });

  it("works without a document or a canvas that supports locking", () => {
    dom.restore();
    const lock = create({ canvas: {} as HTMLCanvasElement });
    lock.request();
    lock.latchForClick();
    lock.release();
    lock.dispose();
    expect(lock.isLocked()).toBe(false);
    expect(onLatchChange).not.toHaveBeenCalled();
  });
});
