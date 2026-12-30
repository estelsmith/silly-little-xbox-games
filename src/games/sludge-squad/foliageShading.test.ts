import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { liftVertexColors, roundFoliageNormals } from "./foliageShading.ts";

describe("foliage shading", () => {
  let engine: NullEngine;
  let scene: Scene;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
  });

  afterEach(() => {
    engine.dispose();
  });

  it("turns a vertical card's sideways normals towards the sky and away from the stem", () => {
    const card = CreatePlane("card", { size: 2 }, scene);
    expect(card.getVerticesData(VertexBuffer.NormalKind)?.[1]).toBeCloseTo(0);

    roundFoliageNormals(card, 0, 0.6);

    const positions = card.getVerticesData(VertexBuffer.PositionKind) ?? [];
    const normals = card.getVerticesData(VertexBuffer.NormalKind) ?? [];
    for (let i = 0; i < normals.length; i += 3) {
      const [nx = 0, ny = 0, nz = 0] = [normals[i], normals[i + 1], normals[i + 2]];
      expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1);
      expect(ny).toBeGreaterThan(0.5);
      expect(Math.sign(nx)).toBe(Math.sign(positions[i] ?? 0));
    }
  });

  it("lifts dark vertex colours to the target, keeps their hue and tames bright tips", () => {
    const card = CreatePlane("card", { size: 2 }, scene);
    const dark = [0.05, 0.1, 0.04, 1];
    const tip = [0.4, 0.8, 0.32, 1];
    card.setVerticesData(VertexBuffer.ColorKind, [...dark, ...dark, ...dark, ...tip], false, 4);

    liftVertexColors(card, 0.8, 0.3);

    const out = card.getVerticesData(VertexBuffer.ColorKind) ?? [];
    const [darkGreen = 0, tipGreen = 0] = [out[1], out[13]];
    expect(darkGreen).toBeGreaterThan(0.5);
    expect(tipGreen / darkGreen).toBeCloseTo(Math.pow(8, 0.3), 2);
    expect((out[0] ?? 0) / darkGreen).toBeCloseTo(0.5, 4);
    expect(out[3]).toBe(1);
  });

  it("leaves a mesh without vertex colours alone", () => {
    const card = CreatePlane("card", { size: 2 }, scene);
    liftVertexColors(card, 0.8, 0.3);
    expect(card.isVerticesDataPresent(VertexBuffer.ColorKind)).toBe(false);
  });
});
