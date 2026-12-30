import type { EffectLayer } from "@babylonjs/core/Layers/effectLayer";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";

/**
 * Compiles the shaders of every mesh in the scene, including meshes that are disabled right now
 * (other operations' biomes, parked effects), so none of them compiles during play.
 *
 * Call it behind the loading screen. `glowSourceIds` holds the unique ids of meshes drawn by
 * `glowLayer`, which uses its own shader for them.
 */
export function compileSceneShaders(
  scene: Scene,
  glowLayer: EffectLayer | null,
  glowSourceIds: ReadonlySet<number>,
): void {
  const engine = scene.getEngine();
  const previousPassId = engine.currentRenderPassId;
  // Effects are stored per render pass, so compile into the slot the main camera reads.
  const mainPassId = scene.activeCamera?.renderPassId ?? previousPassId;
  try {
    for (const mesh of scene.meshes) {
      // A mesh without geometry has no sub-meshes at all
      if (!(mesh instanceof Mesh) || mesh.getTotalVertices() === 0) {
        continue;
      }
      // A thin-instance batch parked at zero instances looks like a plain mesh to Babylon, but it is
      // drawn with the thin-instance shader as soon as it has a visible instance. Show it one.
      const parkedBatch = !mesh.hasThinInstances && mesh.isVerticesDataPresent("world0");
      if (parkedBatch) mesh.thinInstanceCount = 1;
      const instanced = mesh.instances.length > 0 || mesh.hasThinInstances;
      engine.currentRenderPassId = mainPassId;
      mesh.isReady(true, instanced);
      if (glowLayer && glowSourceIds.has(mesh.uniqueId)) {
        // In the main pass's slot, the glow shader would replace the mesh's own one for good.
        engine.currentRenderPassId = glowLayer.mainTexture.renderPassId;
        for (const subMesh of mesh.subMeshes) {
          glowLayer.isReady(subMesh, instanced);
        }
      }
      if (parkedBatch) mesh.thinInstanceCount = 0;
    }
  } finally {
    engine.currentRenderPassId = previousPassId;
  }
}
