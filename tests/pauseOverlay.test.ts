import { Color, Scene } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createEmptyActionMap, type InputReader } from "../src/shared/input.ts";
import {
  createPauseControlsCardCanvas,
  createPauseTipsCardCanvas,
} from "../src/shared/pauseGuide.ts";
import {
  PauseGameOverOverlay,
  handleGameOverOverlayInput,
  handlePauseOverlayInput,
} from "../src/shared/pauseOverlay.ts";
import { installCanvasMock } from "./helpers/canvasMock.ts";

describe("PauseGameOverOverlay", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("lazily builds pause cards, handles gamepad/keyboard focus navigation, and disposes cleanly", () => {
    const scene = new Scene();
    const onResume = vi.fn();
    const onRestart = vi.fn();
    const onReturnToLauncher = vi.fn();
    const createControlsCard = vi.fn(() =>
      createPauseControlsCardCanvas({
        rows: [{ action: "Move", tokens: [{ glyph: "LS" }] }],
        rowStartY: 86,
        rowStepY: 48,
      }),
    );
    const createTipsCard = vi.fn(() =>
      createPauseTipsCardCanvas({
        tips: [{ title: "TIP", colorHex: "#fde047", line1: ["A"], line2: ["B"] }],
      }),
    );
    const overlay = new PauseGameOverOverlay({
      scene,
      width: 1280,
      height: 720,
      gameOverTitle: "GAME OVER",
      line3Color: Color.fromHex("#38bdf8"),
      createControlsCard,
      createTipsCard,
      callbacks: { onResume, onRestart, onReturnToLauncher },
    });

    expect(createControlsCard).not.toHaveBeenCalled();
    expect(createTipsCard).not.toHaveBeenCalled();

    overlay.sync({ showPause: true, showGameOver: false });
    expect(createControlsCard).toHaveBeenCalledTimes(1);
    expect(createTipsCard).toHaveBeenCalledTimes(1);
    expect(overlay.getPauseFocusIndex()).toBe(0);

    const justPressed = createEmptyActionMap();
    const input: InputReader = {
      getSnapshot: () => ({
        held: createEmptyActionMap(),
        justPressed,
        moveX: 0,
        moveY: 0,
        aimX: 0,
        aimY: 0,
        gamepadConnected: false,
      }),
      isHeld: () => false,
      justPressed: (a) => justPressed[a],
    };

    const uiSounds = { playMove: vi.fn(), playConfirm: vi.fn(), playBack: vi.fn() };
    justPressed.right = true;
    handlePauseOverlayInput(input, overlay, uiSounds, onResume, onReturnToLauncher);
    expect(overlay.getPauseFocusIndex()).toBe(1);

    justPressed.right = false;
    justPressed.confirm = true;
    handlePauseOverlayInput(input, overlay, uiSounds, onResume, onReturnToLauncher);
    expect(onReturnToLauncher).toHaveBeenCalledOnce();

    justPressed.confirm = false;
    justPressed.cancel = true;
    handlePauseOverlayInput(input, overlay, uiSounds, onResume, onReturnToLauncher);
    expect(onResume).toHaveBeenCalledOnce();

    // Hiding pause automatically releases pause guide cards; showing pause again rebuilds them
    overlay.sync({
      showPause: false,
      showGameOver: true,
      scoreText: "FINAL SCORE: 100",
      bestText: "BEST SCORE: 500",
      line3Text: "SECTOR 2",
      line4Text: "KILLS: 5",
    });

    overlay.sync({ showPause: true, showGameOver: false });
    expect(createControlsCard).toHaveBeenCalledTimes(2);
    expect(createTipsCard).toHaveBeenCalledTimes(2);

    overlay.sync({ showPause: false, showGameOver: true });

    justPressed.cancel = false;
    justPressed.confirm = true;
    handleGameOverOverlayInput(input, overlay, uiSounds, onRestart, onReturnToLauncher);
    expect(onRestart).toHaveBeenCalledOnce();

    overlay.resetPointers();
    overlay.dispose();
  });
});
