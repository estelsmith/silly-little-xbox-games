import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it } from "vitest";

import { VEHICLE_LIVERY_PAINT } from "./constants.ts";
import { VehicleLiveryPainter } from "./vehicleLivery.ts";

describe("VehicleLiveryPainter", () => {
  let cleanup: (() => void) | null = null;
  afterEach(() => cleanup?.());

  function vehicle(): { root: TransformNode; body: PBRMaterial; wheel: PBRMaterial } {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    cleanup = () => {
      scene.dispose();
      engine.dispose();
    };
    const root = new TransformNode("truck", scene);
    const part = (name: string): PBRMaterial => {
      const mesh = new Mesh(name, scene);
      mesh.parent = root;
      const mat = new PBRMaterial(`${name}-mat`, scene);
      mesh.material = mat;
      return mat;
    };
    return { root, body: part("glb-truck_geometry_0"), wheel: part("glb-truck_WheelFL") };
  }

  /** What the material would send to its shader: paint colour, then how much of it to use. */
  function boundPaint(mat: PBRMaterial): number[] {
    const sent: number[] = [];
    const buffer = {
      updateFloat4: (_name: string, ...rgba: number[]) => sent.push(...rgba),
      updateFloat2: () => undefined,
    } as unknown as UniformBuffer;
    mat.pluginManager?.getPlugin("SludgeVehicleLivery")?.bindForSubMesh(
      buffer,
      mat.getScene(),
      mat.getScene().getEngine(),
      // The livery is the same for every part of the body
      undefined as never,
    );
    return sent;
  }

  it("paints the bodywork, leaves the wheels alone and restores the factory finish", () => {
    const { root, body, wheel } = vehicle();
    const painter = new VehicleLiveryPainter();
    painter.attach(root, "thunder");
    expect(wheel.pluginManager?.getPlugin("SludgeVehicleLivery") ?? null).toBeNull();
    expect(boundPaint(body)[3]).toBe(0);

    painter.setLivery("crimson-raider");
    const crimson = Color3.FromHexString(
      VEHICLE_LIVERY_PAINT["crimson-raider"] ?? "",
    ).toLinearSpace();
    const [r, g, b, strength] = boundPaint(body);
    expect([r, g, b]).toEqual([crimson.r, crimson.g, crimson.b]);
    expect(strength).toBe(1);

    painter.setLivery("olive-drab");
    expect(boundPaint(body)[3]).toBe(0);
  });

  it("paints a vehicle that finishes loading after the livery was picked", () => {
    const { root, body } = vehicle();
    const painter = new VehicleLiveryPainter();
    painter.setLivery("bio-hazard");
    painter.attach(root, "ambulance");
    expect(boundPaint(body)[3]).toBe(1);
  });
});
