import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { installActiveMeshCandidates } from "./activeMeshCandidates.ts";

describe("installActiveMeshCandidates", () => {
  let engine: NullEngine;
  let scene: Scene;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
    const camera = new FreeCamera("cam", new Vector3(0, 0, -10), scene);
    camera.setTarget(Vector3.Zero());
  });

  afterEach(() => {
    engine.dispose();
  });

  const candidateNames = (): string[] => {
    const list = scene.getActiveMeshCandidates();
    return list.data.slice(0, list.length).map((mesh) => mesh.name);
  };

  it("follows toggles on the mesh, on any ancestor, additions and disposal", () => {
    installActiveMeshCandidates(scene);
    const root = new TransformNode("root", scene);
    const limb = new TransformNode("limb", scene);
    limb.parent = root;
    const child = CreateBox("child", {}, scene);
    child.parent = limb;
    const plain = CreateBox("plain", {}, scene);
    expect(candidateNames()).toEqual(["child", "plain"]);

    root.setEnabled(false);
    expect(candidateNames()).toEqual(["plain"]);
    root.setEnabled(true);
    plain.setEnabled(false);
    expect(candidateNames()).toEqual(["child"]);

    child.parent = null;
    root.setEnabled(false);
    expect(candidateNames()).toEqual(["child"]);

    const late = CreateBox("late", {}, scene);
    expect(candidateNames()).toEqual(["child", "late"]);
    late.dispose();
    expect(candidateNames()).toEqual(["child"]);
  });

  it("renders the same active meshes as Babylon's own candidate list and reuses one list", () => {
    const hidden = CreateBox("hidden", {}, scene);
    hidden.setEnabled(false);
    const invisible = CreateBox("invisible", {}, scene);
    invisible.isVisible = false;
    CreateBox("shown", {}, scene);
    const activeNames = (): string[] => {
      scene.render();
      const active = scene.getActiveMeshes();
      return active.data.slice(0, active.length).map((mesh) => mesh.name);
    };
    const defaults = activeNames();
    const restore = installActiveMeshCandidates(scene);
    expect(activeNames()).toEqual(defaults);
    expect(scene.getActiveMeshCandidates()).toBe(scene.getActiveMeshCandidates());
    expect(candidateNames()).not.toContain("hidden");

    restore();
    expect(candidateNames()).toContain("hidden");
  });
});
