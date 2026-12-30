import type { Material } from "@babylonjs/core/Materials/material";
import { MaterialPluginBase } from "@babylonjs/core/Materials/materialPluginBase";
import type { UniformBuffer } from "@babylonjs/core/Materials/uniformBuffer";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";

import { VEHICLE_LIVERY_PAINT } from "./constants.ts";
import type { VehicleKind, VehicleLiveryId } from "./types.ts";

/** Brightness of clean factory paint in each baked texture (linear); it becomes the livery colour. */
const FACTORY_PAINT_LUMINANCE: Readonly<Record<VehicleKind, number>> = {
  maverick: 0.17,
  thunder: 0.38,
  ambulance: 0.8,
};

/**
 * Finds the paint texels. The two trucks are green all over; the ambulance has white panels with
 * red lettering, which turns white so it stays readable. All three share this one program: Babylon
 * reuses a compiled effect for equal defines, so per-vehicle source would silently be ignored.
 */
const PAINT_SHADER = `vec3 liveryBase = surfaceAlbedo;
float liveryMax = max(max(liveryBase.r, max(liveryBase.g, liveryBase.b)), 0.001);
float liveryMin = min(liveryBase.r, min(liveryBase.g, liveryBase.b));
float liveryLum = dot(liveryBase, vec3(0.2126, 0.7152, 0.0722));
float liveryGreen = smoothstep(0.12, 0.34, (min(liveryBase.r, liveryBase.g) - liveryBase.b) / liveryMax)
  * smoothstep(-0.2, -0.04, (liveryBase.g - liveryBase.r) / liveryMax);
float liveryWhite = (1.0 - smoothstep(0.3, 0.55, (liveryMax - liveryMin) / liveryMax))
  * smoothstep(0.12, 0.3, liveryLum);
float liveryRed = smoothstep(0.5, 0.75, (liveryBase.r - max(liveryBase.g, liveryBase.b)) / liveryMax)
  * (1.0 - smoothstep(0.1, 0.25, abs(liveryBase.g - liveryBase.b) / liveryMax));
surfaceAlbedo = mix(surfaceAlbedo, vec3(0.62) * smoothstep(0.02, 0.32, liveryBase.r), liveryRed * liveryBody.y * liveryPaint.a);
surfaceAlbedo = mix(surfaceAlbedo, min(liveryPaint.rgb * liveryLum * liveryBody.x, vec3(1.0)), mix(liveryGreen, liveryWhite, liveryBody.y) * liveryPaint.a);`;

/** Repaints the bodywork in the pixel shader, so dirt, glass, rust and shading stay in the texture. */
class VehicleLiveryPlugin extends MaterialPluginBase {
  private readonly kind: VehicleKind;
  readonly paint = Color3.White();
  strength = 0;

  constructor(material: PBRMaterial, kind: VehicleKind) {
    super(material, "SludgeVehicleLivery", 200, undefined, true, true);
    this.kind = kind;
    this._bindsMaterialValuesOnly = true;
  }

  public override getClassName(): string {
    return "SludgeVehicleLiveryPlugin";
  }

  public override getUniforms(): {
    ubo: { name: string; size: number; type: string }[];
    fragment: string;
  } {
    return {
      ubo: [
        { name: "liveryPaint", size: 4, type: "vec4" },
        { name: "liveryBody", size: 2, type: "vec2" },
      ],
      fragment: "uniform vec4 liveryPaint;\nuniform vec2 liveryBody;",
    };
  }

  public override bindForSubMesh(uniformBuffer: UniformBuffer): void {
    uniformBuffer.updateFloat4(
      "liveryPaint",
      this.paint.r,
      this.paint.g,
      this.paint.b,
      this.strength,
    );
    uniformBuffer.updateFloat2(
      "liveryBody",
      1 / FACTORY_PAINT_LUMINANCE[this.kind],
      this.kind === "ambulance" ? 1 : 0,
    );
  }

  public override getCustomCode(shaderType: string): Record<string, string> | null {
    return shaderType === "fragment" ? { CUSTOM_FRAGMENT_UPDATE_ALBEDO: PAINT_SHADER } : null;
  }
}

/** Paints the three drivable vehicles in the livery picked in the barracks. */
export class VehicleLiveryPainter {
  private readonly plugins: VehicleLiveryPlugin[] = [];
  private livery: VehicleLiveryId = "olive-drab";

  /** Call once per vehicle model, before its shaders are compiled. */
  attach(root: TransformNode, kind: VehicleKind): void {
    const painted = new Set<Material>();
    for (const mesh of root.getChildMeshes(false)) {
      const mat = mesh.material;
      if (!mesh.name.endsWith("geometry_0") || !(mat instanceof PBRMaterial) || painted.has(mat)) {
        continue;
      }
      painted.add(mat);
      const plugin = new VehicleLiveryPlugin(mat, kind);
      this.applyTo(plugin);
      this.plugins.push(plugin);
    }
  }

  /** Cheap to call every frame: only a changed livery does any work. */
  setLivery(livery: VehicleLiveryId): void {
    if (livery === this.livery) return;
    this.livery = livery;
    for (const plugin of this.plugins) {
      this.applyTo(plugin);
    }
  }

  dispose(): void {
    this.plugins.length = 0;
  }

  private applyTo(plugin: VehicleLiveryPlugin): void {
    const hex = VEHICLE_LIVERY_PAINT[this.livery];
    plugin.strength = hex === null ? 0 : 1;
    if (hex !== null) {
      Color3.FromHexString(hex).toLinearSpaceToRef(plugin.paint);
    }
  }
}
