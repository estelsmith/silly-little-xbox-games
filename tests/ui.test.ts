import { BaseAlign, Color, TextAlign, vec } from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createUiButton } from "../src/shared/ui.ts";
import { installCanvasMock } from "./helpers/canvasMock.ts";

describe("createUiButton", () => {
  let restoreCanvas: () => void;

  beforeAll(() => {
    restoreCanvas = installCanvasMock();
  });

  afterAll(() => {
    restoreCanvas();
  });

  it("centers label text and requires matched pointerdown -> pointerup on the same button", () => {
    const onClick = vi.fn();
    let enabled = true;
    const btn = createUiButton({
      text: "Resume",
      pos: vec(100, 100),
      width: 200,
      height: 50,
      color: Color.Green,
      strokeColor: Color.White,
      isEnabled: () => enabled,
      onClick,
    });

    expect(btn.label.pos.x).toBe(0);
    expect(btn.label.pos.y).toBe(0);
    expect(btn.label.font.textAlign).toBe(TextAlign.Center);
    expect(btn.label.font.baseAlign).toBe(BaseAlign.Middle);

    // Stray pointerup without pointerdown does not trigger click
    btn.actor.emit("pointerup", {} as never);
    expect(onClick).not.toHaveBeenCalled();

    // pointerdown followed by pointerleave cancels click
    btn.actor.emit("pointerdown", {} as never);
    btn.actor.emit("pointerleave", {} as never);
    btn.actor.emit("pointerup", {} as never);
    expect(onClick).not.toHaveBeenCalled();

    // Disabled button ignores clicks
    enabled = false;
    btn.actor.emit("pointerdown", {} as never);
    btn.actor.emit("pointerup", {} as never);
    expect(onClick).not.toHaveBeenCalled();

    // Enabled matched pointerdown -> pointerup triggers click once
    enabled = true;
    btn.actor.emit("pointerdown", {} as never);
    btn.actor.emit("pointerup", {} as never);
    expect(onClick).toHaveBeenCalledOnce();

    // Hiding resets pending pointer state
    btn.actor.emit("pointerdown", {} as never);
    btn.setVisible(false);
    btn.actor.emit("pointerup", {} as never);
    expect(onClick).toHaveBeenCalledOnce();
    expect(btn.actor.graphics.isVisible).toBe(false);
    expect(btn.label.graphics.isVisible).toBe(false);
  });

  it("supports hover callbacks and focused highlight scaling", () => {
    const onHover = vi.fn();
    let enabled = true;
    const btn = createUiButton({
      text: "Launcher",
      pos: vec(100, 100),
      width: 200,
      height: 50,
      color: Color.Gray,
      strokeColor: Color.White,
      selectedScale: 1.06,
      isEnabled: () => enabled,
      onHover,
      onClick: vi.fn(),
    });

    btn.actor.emit("pointerenter", {} as never);
    expect(onHover).toHaveBeenCalledOnce();

    enabled = false;
    btn.actor.emit("pointerenter", {} as never);
    expect(onHover).toHaveBeenCalledOnce();

    btn.setFocused(true);
    expect(btn.actor.scale.x).toBeCloseTo(1.06);
    btn.setFocused(false);
    expect(btn.actor.scale.x).toBe(1);
  });
});
