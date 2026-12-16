import {
  Actor,
  BaseAlign,
  Color,
  CoordPlane,
  ImageFiltering,
  PointerButton,
  PointerType,
  TextAlign,
  vec,
} from "excalibur";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  SCORE_FORMATTER,
  bindPointerClick,
  clearCachedUiFonts,
  computeRenderPixelRatio,
  createCrispCanvas,
  createDimBackdropActor,
  createUiButton,
  createUiLabel,
  getCachedColor,
  getCachedUiFont,
  traceRoundedRect,
  UI_CANVAS_QUALITY,
} from "../src/shared/ui.ts";
import {
  appendInlineHintElements,
  createXboxGlyphElement,
  drawInlineHintLine,
  drawXboxGlyph,
  measureXboxGlyphWidth,
  XBOX_ICON_URLS,
  type XboxGlyphId,
} from "../src/shared/xboxIcons.ts";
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
    const scaleSpy = vi.spyOn(btn.actor.scale, "setTo");
    // P9: redundant setFocused(true) is a no-op
    btn.setFocused(true);
    expect(scaleSpy).not.toHaveBeenCalled();
    btn.setFocused(false);
    expect(scaleSpy).toHaveBeenCalledOnce();
    expect(btn.actor.scale.x).toBe(1);

    // M5: dispose unsubscribes button pointer handlers cleanly
    btn.dispose();
    btn.actor.emit("pointerenter", {} as never);
    expect(onHover).toHaveBeenCalledOnce();
  });

  it("ignores non-primary mouse buttons in bindPointerClick while allowing left click and touch, and unsubscribes on dispose", () => {
    const actor = new Actor({ pos: vec(0, 0), width: 100, height: 40 });
    const onClick = vi.fn();
    const handle = bindPointerClick(actor, { onClick });

    // Right-click and middle-click do not fire onClick
    actor.emit("pointerdown", {
      button: PointerButton.Right,
      pointerType: PointerType.Mouse,
    } as never);
    actor.emit("pointerup", {
      button: PointerButton.Right,
      pointerType: PointerType.Mouse,
    } as never);
    actor.emit("pointerdown", {
      button: PointerButton.Middle,
      pointerType: PointerType.Mouse,
    } as never);
    actor.emit("pointerup", {
      button: PointerButton.Middle,
      pointerType: PointerType.Mouse,
    } as never);
    expect(onClick).not.toHaveBeenCalled();

    // Left-click fires onClick
    actor.emit("pointerdown", {
      button: PointerButton.Left,
      pointerType: PointerType.Mouse,
    } as never);
    actor.emit("pointerup", {
      button: PointerButton.Left,
      pointerType: PointerType.Mouse,
    } as never);
    expect(onClick).toHaveBeenCalledTimes(1);

    // Touch tap (PointerButton.Unknown + PointerType.Touch) fires onClick
    actor.emit("pointerdown", {
      button: PointerButton.Unknown,
      pointerType: PointerType.Touch,
    } as never);
    actor.emit("pointerup", {
      button: PointerButton.Unknown,
      pointerType: PointerType.Touch,
    } as never);
    expect(onClick).toHaveBeenCalledTimes(2);

    // Disposing removes all listeners
    handle.dispose();
    actor.emit("pointerdown", {
      button: PointerButton.Left,
      pointerType: PointerType.Mouse,
    } as never);
    actor.emit("pointerup", {
      button: PointerButton.Left,
      pointerType: PointerType.Mouse,
    } as never);
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("supports bindPointerClick and clamps traceRoundedRect radii", () => {
    const actor = new Actor({ pos: vec(0, 0), width: 100, height: 40 });
    const onClick = vi.fn();
    const handle = bindPointerClick(actor, { onClick });

    actor.emit("pointerdown", {} as never);
    handle.resetPointer();
    actor.emit("pointerup", {} as never);
    expect(onClick).not.toHaveBeenCalled();

    actor.emit("pointerdown", {} as never);
    actor.emit("pointerup", {} as never);
    expect(onClick).toHaveBeenCalledOnce();

    const moveTo = vi.fn();
    const fakeCtx = {
      beginPath: vi.fn(),
      moveTo,
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    // Radius 50 on a 40x20 rect must clamp to 10 (half of min dimension)
    traceRoundedRect(fakeCtx, 0, 0, 40, 20, 50);
    expect(moveTo).toHaveBeenCalledWith(10, 0);
  });

  it("measures and draws all Xbox controller button glyphs and inline hint lines", () => {
    const allGlyphs: readonly XboxGlyphId[] = [
      "A",
      "B",
      "X",
      "Y",
      "LB",
      "RB",
      "LT",
      "RT",
      "LS",
      "RS",
      "DPAD",
      "MENU",
    ];
    const fillText = vi.fn();
    const fakeCtx = new Proxy<Record<string, unknown>>(
      {},
      {
        get: (_target, prop) => {
          if (prop === "measureText") {
            return (text: string) => ({ width: text.length * 8 });
          }
          if (prop === "fillText") {
            return fillText;
          }
          return vi.fn();
        },
      },
    ) as unknown as CanvasRenderingContext2D;

    for (const glyph of allGlyphs) {
      expect(XBOX_ICON_URLS[glyph]).toBeTruthy();
      expect(measureXboxGlyphWidth(glyph, 22)).toBeGreaterThanOrEqual(22);
      expect(() => {
        drawXboxGlyph(fakeCtx, glyph, 40, 40, 22);
      }).not.toThrow();
    }

    // Shared DOM SVG icon helpers for HTML/Babylon HUDs
    const createdNodes: {
      tag: string;
      src?: string;
      alt?: string;
      textContent?: string;
      dataset: Record<string, string>;
      style: Record<string, string>;
      children: unknown[];
      appendChild: (c: unknown) => void;
    }[] = [];
    const fakeDoc = {
      createElement: (tag: string) => {
        const node = {
          tag,
          dataset: {} as Record<string, string>,
          style: {} as Record<string, string>,
          children: [] as unknown[],
          appendChild(child: unknown) {
            this.children.push(child);
          },
        };
        createdNodes.push(node);
        return node;
      },
    } as unknown as Document;

    const standalone = createXboxGlyphElement(fakeDoc, "RT");
    expect(standalone.dataset["xboxGlyph"]).toBe("RT");
    expect(standalone.src).toBe(XBOX_ICON_URLS.RT);

    const parent = fakeDoc.createElement("div");
    appendInlineHintElements(fakeDoc, parent, ["Hold ", { glyph: "A" }, " to fly"], {
      sizePx: 20,
      inline: true,
    });
    expect((parent as unknown as { children: unknown[] }).children).toHaveLength(3);

    const leftW = drawInlineHintLine(fakeCtx, ["Press ", { glyph: "X" }, " to reload"], 20, 20, {
      fontSize: 14,
      color: "#cbd5e1",
      align: "left",
    });
    expect(leftW).toBeGreaterThan(100);
    drawInlineHintLine(
      fakeCtx,
      [{ glyph: "DPAD" }, " Select ", { glyph: "A" }, " Confirm"],
      200,
      20,
      {
        fontSize: 18,
        bold: true,
        color: "#cbd5e1",
        align: "center",
      },
    );
    drawInlineHintLine(fakeCtx, [{ glyph: "RB" }, " / ", { glyph: "A" }], 400, 20, {
      fontSize: 15,
      color: "#cbd5e1",
      align: "right",
    });
    expect(fillText).toHaveBeenCalled();
  });

  it("computes HiDPI render pixel ratio across 720p, 1080p, 1440p, Retina, and 4K displays", () => {
    // 720p at 1x stays 1x
    expect(computeRenderPixelRatio(1280, 720, 1)).toBe(1);
    // 1080p monitor at 1x scales to 1.5x (native 1920x1080 backing buffer)
    expect(computeRenderPixelRatio(1920, 1080, 1)).toBeCloseTo(1.5);
    // 1440p monitor at 1x scales to 2x (native 2560x1440)
    expect(computeRenderPixelRatio(2560, 1440, 1)).toBe(2);
    // Retina MacBook (dpr=2) or 4K TV caps cleanly at 2x
    expect(computeRenderPixelRatio(1440, 900, 2)).toBe(2);
    expect(computeRenderPixelRatio(3840, 2160, 2)).toBe(2);
    // Invalid inputs safely fall back to 1
    expect(computeRenderPixelRatio(0, Number.NaN, -1)).toBe(1);
  });

  it("creates supersampled blended Canvas graphics via createCrispCanvas", () => {
    const draw = vi.fn();
    const canvas = createCrispCanvas({ width: 320, height: 80, draw });
    expect(canvas.width).toBe(320);
    expect(canvas.height).toBe(80);
    expect(canvas.quality).toBe(UI_CANVAS_QUALITY);
    expect(canvas.smoothing).toBe(true);
    expect(canvas.filtering).toBe(ImageFiltering.Blended);
  });

  it("caches UI fonts by color, size, and alignment and resets on clearCachedUiFonts", () => {
    clearCachedUiFonts();
    const a = getCachedUiFont("#fde047", 20);
    const b = getCachedUiFont("#fde047", 20);
    const c = getCachedUiFont("#fde047", 20, TextAlign.Left);

    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a.bold).toBe(true);
    expect(a.baseAlign).toBe(BaseAlign.Middle);
    expect(c.textAlign).toBe(TextAlign.Left);

    clearCachedUiFonts();
    const a2 = getCachedUiFont("#fde047", 20);
    expect(a2 === a).toBe(false);
  });

  it("provides cached colors, score formatting, zero-bitmap dim backdrops, and Screen coordPlane support", () => {
    expect(SCORE_FORMATTER.format(123456)).toBe("123,456");
    const c1 = getCachedColor("#38bdf8");
    const c2 = getCachedColor("#38bdf8");
    expect(c1).toBe(c2);

    const drawRectangle = vi.fn();
    const backdrop = createDimBackdropActor({
      width: 1280,
      height: 720,
      color: Color.fromRGB(0, 0, 0, 0.8),
      z: 60,
      coordPlane: CoordPlane.Screen,
    });
    expect(backdrop.transform.coordPlane).toBe(CoordPlane.Screen);
    expect(backdrop.graphics.forceOnScreen).toBe(true);
    expect(backdrop.hasTag("ex.is_sleeping")).toBe(true);
    backdrop.graphics.onPostDraw?.({ drawRectangle } as never, 16);
    expect(drawRectangle).toHaveBeenCalledOnce();

    const lbl = createUiLabel({
      text: "SCORE",
      pos: vec(10, 10),
      size: 16,
      color: Color.White,
      coordPlane: CoordPlane.Screen,
    });
    expect(lbl.transform.coordPlane).toBe(CoordPlane.Screen);

    const btn = createUiButton({
      text: "OK",
      pos: vec(50, 50),
      width: 100,
      height: 40,
      color: Color.Blue,
      strokeColor: Color.White,
      coordPlane: CoordPlane.Screen,
      onClick: vi.fn(),
    });
    expect(btn.actor.transform.coordPlane).toBe(CoordPlane.Screen);
    expect(btn.label.transform.coordPlane).toBe(CoordPlane.Screen);
    btn.dispose();
  });
});
