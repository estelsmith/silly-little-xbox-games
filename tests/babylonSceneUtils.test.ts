import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canPaintTextures,
  cubeFaceDirection,
  findNamedAnimationGroup,
  hasWebGlContext,
} from "../src/shared/babylonSceneUtils.ts";

function fakeScene(engine: { canvas: object | null; gl?: object }): Scene {
  return {
    getEngine: () => ({ getRenderingCanvas: () => engine.canvas, _gl: engine.gl }),
  } as unknown as Scene;
}

describe("canPaintTextures", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("asks each document only once when it can paint", () => {
    const createElement = vi.fn(() => ({ getContext: () => ({}) }));
    vi.stubGlobal("document", { createElement });
    expect(canPaintTextures(fakeScene({ canvas: {} }))).toBe(true);
    expect(canPaintTextures(fakeScene({ canvas: {} }))).toBe(true);
    expect(createElement).toHaveBeenCalledTimes(1);
  });

  it("asks again after a failure, so one bad moment does not last all session", () => {
    let context: object | null = null;
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => context }) });
    expect(canPaintTextures(fakeScene({ canvas: {} }))).toBe(false);
    context = {};
    expect(canPaintTextures(fakeScene({ canvas: {} }))).toBe(true);
  });

  it("is false without a canvas, a document or 2D support", () => {
    expect(canPaintTextures(fakeScene({ canvas: {} }))).toBe(false);
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => null }) });
    expect(canPaintTextures(fakeScene({ canvas: {} }))).toBe(false);
    vi.stubGlobal("document", {
      createElement: () => {
        throw new Error("no canvas here");
      },
    });
    expect(canPaintTextures(fakeScene({ canvas: {} }))).toBe(false);
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({}) }) });
    expect(canPaintTextures(fakeScene({ canvas: null }))).toBe(false);
  });
});

describe("hasWebGlContext", () => {
  it("needs both a canvas and a live context", () => {
    expect(hasWebGlContext(fakeScene({ canvas: {}, gl: {} }))).toBe(true);
    expect(hasWebGlContext(fakeScene({ canvas: {} }))).toBe(false);
    expect(hasWebGlContext(fakeScene({ canvas: null, gl: {} }))).toBe(false);
  });
});

describe("findNamedAnimationGroup", () => {
  const groups = (...names: string[]) => names.map((name) => ({ name }) as AnimationGroup);
  const find = (clip: string, ...names: string[]) =>
    findNamedAnimationGroup(groups(...names), clip)?.name;

  it("matches the clip name after any exporter prefix, ignoring case", () => {
    for (const name of ["Walk", " walk ", "Rig_Walk", "rig-walk", "Rig Walk", "rig.WALK"]) {
      expect(find("Walk", "Idle", name)).toBe(name);
    }
  });

  it("prefers a whole-name match over an earlier partial one", () => {
    expect(find("Walk", "WalkFast", "Rig_Walk")).toBe("Rig_Walk");
    expect(find("Walk", "Idle", "WalkFast", "SlowWalking")).toBe("WalkFast");
    expect(find("Run", "Idle", "Walk")).toBeUndefined();
  });
});

describe("cubeFaceDirection", () => {
  it("looks along each face's axis at its centre and stays unit length off centre", () => {
    const out: [number, number, number] = [0, 0, 0];
    const centres = [0, 1, 2, 3, 4, 5].map((face) => {
      cubeFaceDirection(face, 0, 0, out);
      return out.map((value) => value + 0);
    });
    expect(centres).toEqual([
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ]);
    cubeFaceDirection(0, 0.5, -1, out);
    expect(Math.hypot(...out)).toBeCloseTo(1, 12);
    expect(out.map(Math.sign)).toEqual([1, 1, -1]);
  });
});
