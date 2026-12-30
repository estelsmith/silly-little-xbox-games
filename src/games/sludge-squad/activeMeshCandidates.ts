import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { ISmartArrayLike } from "@babylonjs/core/Misc/smartArray";
import type { Scene } from "@babylonjs/core/scene";

interface CandidateList extends ISmartArrayLike<AbstractMesh> {
  data: AbstractMesh[];
  length: number;
}

/**
 * Collects every mesh that is enabled (itself and all its ancestors) into `out` without allocating.
 * Returns the number of candidates written.
 */
function collectEnabledMeshes(
  meshes: readonly AbstractMesh[],
  out: { readonly data: AbstractMesh[]; length: number },
): number {
  const data = out.data;
  const total = meshes.length;
  let count = 0;
  for (let i = 0; i < total; i += 1) {
    const mesh = meshes[i];
    if (mesh?.isEnabled()) {
      data[count] = mesh;
      count += 1;
    }
  }
  out.length = count;
  return count;
}

/**
 * Hands Babylon only the enabled meshes as active-mesh candidates.
 *
 * The game parks about 2,600 pooled meshes with `setEnabled(false)`. Babylon's default candidate
 * list is all of `scene.meshes`, and it does LOD bookkeeping, vertex counting and readiness checks
 * on each one before it looks at `isEnabled()`. Asking `isEnabled()` first is much cheaper and gives
 * the same active set, because a disabled mesh can never become active.
 *
 * The list is rebuilt on every call instead of being kept up to date from observers: a mesh can be
 * enabled, disabled, reparented, added or disposed by any system at any time, and Babylon sends no
 * event to the descendants of a toggled parent.
 *
 * Returns a function that restores Babylon's default candidates.
 */
export function installActiveMeshCandidates(scene: Scene): () => void {
  const candidates: CandidateList = { data: [], length: 0 };
  const previous = scene.getActiveMeshCandidates;
  const provide = (): ISmartArrayLike<AbstractMesh> => {
    collectEnabledMeshes(scene.meshes, candidates);
    return candidates;
  };
  scene.getActiveMeshCandidates = provide;
  return () => {
    candidates.data.length = 0;
    candidates.length = 0;
    if (scene.getActiveMeshCandidates === provide) {
      scene.getActiveMeshCandidates = previous;
    }
  };
}
