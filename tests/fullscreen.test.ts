import { describe, expect, it, vi } from "vitest";
import { requestAppFullscreen, type FullscreenDocument } from "../src/shared/fullscreen.ts";

describe("requestAppFullscreen", () => {
  it("returns false when document is unavailable", async () => {
    await expect(requestAppFullscreen(null)).resolves.toBe(false);
  });

  it("returns true without requesting if already fullscreen", async () => {
    const requestFullscreen = vi.fn(() => Promise.resolve());
    const doc: FullscreenDocument = {
      fullscreenElement: {} as Element,
      documentElement: { requestFullscreen },
    };

    await expect(requestAppFullscreen(doc)).resolves.toBe(true);
    expect(requestFullscreen).not.toHaveBeenCalled();
  });

  it("requests fullscreen and returns true on success", async () => {
    const requestFullscreen = vi.fn(() => Promise.resolve());
    const doc: FullscreenDocument = {
      fullscreenElement: null,
      documentElement: { requestFullscreen },
    };

    await expect(requestAppFullscreen(doc)).resolves.toBe(true);
    expect(requestFullscreen).toHaveBeenCalledOnce();
  });

  it("returns false gracefully when fullscreen request is rejected", async () => {
    const requestFullscreen = vi.fn(() => Promise.reject(new Error("Denied")));
    const doc: FullscreenDocument = {
      fullscreenElement: null,
      documentElement: { requestFullscreen },
    };

    await expect(requestAppFullscreen(doc)).resolves.toBe(false);
  });
});
