export interface PointerLockOptions {
  readonly canvas: HTMLCanvasElement;
  /** True while live gameplay wants the mouse: playing, unpaused, no overlay, not loading. */
  readonly canAcquire: () => boolean;
  /**
   * `true` when a click is about to acquire the lock, so the game must ignore that button until it
   * is released. `false` when the lock was refused and clicks should act normally again.
   */
  readonly onLatchChange: (latched: boolean) => void;
  /** Runs on a click that may acquire the lock. Unlock audio here. */
  readonly onBeforeAcquire?: () => void;
  /** Checked when the player leaves the lock themselves (Escape). Return true to pause. */
  readonly shouldPauseOnUnlock: () => boolean;
  /** Pause the game. Runs only when `shouldPauseOnUnlock()` returned true. */
  readonly onUnlockedByPlayer: () => void;
  readonly onLocked?: () => void;
  /** Every document `mousemove`. Gate on gameplay state inside the callback. */
  readonly onMouseMove?: (event: MouseEvent, locked: boolean) => void;
  /** Defaults to true. Set false to drive `latchForClick()` / `request()` from custom handlers. */
  readonly bindCanvasClicks?: boolean;
  /**
   * Latch only the first click of each attempt, for hosts that ignore a request without ever
   * rejecting it. Call `resetAttempt()` whenever gameplay (re)starts. Defaults to false.
   */
  readonly latchOncePerAttempt?: boolean;
}

/**
 * Mouse capture for a 3D game canvas: requests the lock on click, latches the acquiring click so
 * it never fires a shot, falls back cleanly when the browser refuses, and tells the game to pause
 * when the player presses Escape but not when the game released the lock itself.
 */
export class PointerLockController {
  private readonly options: PointerLockOptions;
  private readonly canvas: HTMLCanvasElement;
  private wasLocked: boolean;
  private releasedByGame = false;
  private blocked = false;
  private attempted = false;
  private disposed = false;

  constructor(options: PointerLockOptions) {
    this.options = options;
    this.canvas = options.canvas;
    this.wasLocked = this.isLocked();

    if (options.bindCanvasClicks !== false && typeof this.canvas.addEventListener === "function") {
      this.canvas.addEventListener("mousedown", this.handleMouseDown);
      this.canvas.addEventListener("click", this.handleClick);
    }
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("pointerlockchange", this.handleLockChange);
      document.addEventListener("pointerlockerror", this.handleLockError);
      if (options.onMouseMove) {
        document.addEventListener("mousemove", this.handleMouseMove);
      }
    }
  }

  isLocked(): boolean {
    return typeof document !== "undefined" && document.pointerLockElement === this.canvas;
  }

  /** Releases the lock without triggering `onUnlockedByPlayer`. */
  release(): void {
    if (this.isLocked()) {
      this.releasedByGame = true;
      this.exitLock();
    }
  }

  /** Requests the lock if gameplay wants it. Must run inside a click or key handler. */
  request(): void {
    if (!this.options.canAcquire() || !this.canRequest()) {
      return;
    }
    this.latchForClick();
    this.attempted = true;
    this.releasedByGame = false;
    try {
      const result: unknown = this.canvas.requestPointerLock();
      if (result && typeof (result as Promise<void>).then === "function") {
        void (result as Promise<void>).then(
          () => {
            this.handleGranted();
          },
          () => {
            this.handleRefused();
          },
        );
      }
    } catch {
      // Headless, blocked by the host, or still in the browser's post-Escape cooldown
      this.handleRefused();
    }
  }

  /** Latches the current click if it is about to acquire the lock. */
  latchForClick(): void {
    if (
      this.canRequest() &&
      !this.blocked &&
      !(this.options.latchOncePerAttempt === true && this.attempted)
    ) {
      this.options.onLatchChange(true);
    }
  }

  /** Lets the next click latch again. Only matters with `latchOncePerAttempt`. */
  resetAttempt(): void {
    this.attempted = false;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.release();
    this.disposed = true;
    if (typeof this.canvas.removeEventListener === "function") {
      this.canvas.removeEventListener("mousedown", this.handleMouseDown);
      this.canvas.removeEventListener("click", this.handleClick);
    }
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("pointerlockchange", this.handleLockChange);
      document.removeEventListener("pointerlockerror", this.handleLockError);
      document.removeEventListener("mousemove", this.handleMouseMove);
    }
  }

  private canRequest(): boolean {
    return (
      typeof document !== "undefined" &&
      document.pointerLockElement !== this.canvas &&
      typeof this.canvas.requestPointerLock === "function"
    );
  }

  private exitLock(): void {
    try {
      if (this.isLocked() && typeof document.exitPointerLock === "function") {
        document.exitPointerLock();
      }
    } catch {
      // Headless documents may throw here; there is no lock to leave
    }
  }

  private handleGranted(): void {
    if (this.disposed) {
      this.exitLock();
      return;
    }
    // The browser can grant the lock after the player has already paused. Give the mouse back.
    // Live play that merely stopped accepting new requests (an open weapon wheel) keeps it.
    if (!this.options.canAcquire() && !this.options.shouldPauseOnUnlock()) {
      this.release();
      return;
    }
    this.blocked = false;
  }

  private handleRefused(): void {
    if (this.disposed) {
      return;
    }
    this.blocked = true;
    this.options.onLatchChange(false);
  }

  private readonly handleMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0 || !this.options.canAcquire()) {
      return;
    }
    this.options.onBeforeAcquire?.();
    this.latchForClick();
  };

  private readonly handleClick = (): void => {
    if (!this.options.canAcquire()) {
      return;
    }
    this.options.onBeforeAcquire?.();
    this.request();
  };

  private readonly handleLockError = (): void => {
    this.handleRefused();
  };

  private readonly handleLockChange = (): void => {
    const locked = this.isLocked();
    if (this.wasLocked && !locked) {
      const shouldPause = !this.releasedByGame && this.options.shouldPauseOnUnlock();
      this.releasedByGame = false;
      this.wasLocked = false;
      if (shouldPause) {
        this.options.onUnlockedByPlayer();
      }
      return;
    }
    this.wasLocked = locked;
    if (locked) {
      this.blocked = false;
      this.attempted = false;
      this.options.onLocked?.();
    }
  };

  private readonly handleMouseMove = (event: MouseEvent): void => {
    this.options.onMouseMove?.(event, this.isLocked());
  };
}
