import "@babylonjs/core/Meshes/thinInstanceMesh";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import type { EffectLayer } from "@babylonjs/core/Layers/effectLayer";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { compileSceneShaders } from "./shaderWarmup.ts";

describe("compileSceneShaders", () => {
  let engine: NullEngine;
  let scene: Scene;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    new FreeCamera("cam", new Vector3(0, 0, -10), scene);
  });

  afterEach(() => {
    engine.dispose();
  });

  const box = (name: string): Mesh => {
    const mesh = CreateBox(name, {}, scene);
    mesh.material = new StandardMaterial(`${name}-mat`, scene);
    return mesh;
  };

  it("compiles meshes under a disabled root for the main camera's pass", () => {
    const root = new TransformNode("parked-biome", scene);
    root.setEnabled(false);
    const parked = box("parked");
    parked.parent = root;
    scene.render();
    expect(parked.subMeshes[0]?.effect ?? null).toBeNull();
    const passBefore = engine.currentRenderPassId;

    compileSceneShaders(scene, null, new Set());

    expect(engine.currentRenderPassId).toBe(passBefore);
    engine.currentRenderPassId = scene.activeCamera?.renderPassId ?? -1;
    expect(parked.subMeshes[0]?.effect).toBeTruthy();
  });

  it("skips empty group meshes", () => {
    new Mesh("empty-group", scene);
    const solid = box("solid");

    compileSceneShaders(scene, null, new Set());

    engine.currentRenderPassId = scene.activeCamera?.renderPassId ?? -1;
    expect(solid.subMeshes[0]?.effect).toBeTruthy();
  });

  it("compiles the instanced shader for a thin-instance batch parked at zero instances", () => {
    const batch = box("batch");
    batch.thinInstanceSetBuffer("matrix", new Float32Array(Matrix.Identity().asArray()), 16);
    batch.thinInstanceCount = 0;

    compileSceneShaders(scene, null, new Set());

    engine.currentRenderPassId = scene.activeCamera?.renderPassId ?? -1;
    expect(batch.subMeshes[0]?.effect?.defines).toContain("#define INSTANCES");
    expect(batch.subMeshes[0]?.effect?.defines).toContain("#define THIN_INSTANCES");
    expect(batch.thinInstanceCount).toBe(0);
  });

  it("prepares the glow shader only for meshes that glow, in the glow pass's own slot", () => {
    const lamp = box("lamp");
    box("wall");
    const glowPassId = engine.createRenderPassId("glow");
    const prepared: [string, number][] = [];
    const glow = {
      mainTexture: { renderPassId: glowPassId },
      isReady: (subMesh: { getMesh(): { name: string } }) =>
        prepared.push([subMesh.getMesh().name, engine.currentRenderPassId]),
    } as unknown as EffectLayer;

    compileSceneShaders(scene, glow, new Set([lamp.uniqueId]));

    expect(prepared).toEqual([["lamp", glowPassId]]);
  });
});
