/** Small Babylon.js helpers for 3D games. Import only from 3D games. */
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { Scene } from "@babylonjs/core/scene";

const canvas2dDocuments = new WeakSet<Document>();

function supportsCanvas2d(doc: Document): boolean {
  if (canvas2dDocuments.has(doc)) {
    return true;
  }
  try {
    const probe = doc.createElement("canvas");
    probe.width = 4;
    probe.height = 4;
    if (probe.getContext("2d") !== null) {
      canvas2dDocuments.add(doc);
      return true;
    }
  } catch {
    // A test document without 2D canvas support.
  }
  return false;
}

/** Whether textures can be painted on a 2D canvas here. False in headless tests. */
export function canPaintTextures(scene: Scene): boolean {
  return (
    Boolean(scene.getEngine().getRenderingCanvas()) &&
    typeof document !== "undefined" &&
    supportsCanvas2d(document)
  );
}

/**
 * Whether the scene draws with a real WebGL context. A headless `NullEngine` can be given a mock
 * canvas and still have none.
 */
export function hasWebGlContext(scene: Scene): boolean {
  const engine = scene.getEngine();
  return Boolean(engine.getRenderingCanvas()) && Boolean(Reflect.get(engine, "_gl"));
}

/**
 * Finds a model's animation by its clip name, ignoring case and any prefix the exporter added
 * (`Rig_Walk`, `rig-walk`, `Rig|walk.001`). Falls back to the first name that contains it.
 */
export function findNamedAnimationGroup(
  groups: readonly AnimationGroup[],
  clipName: string,
): AnimationGroup | null {
  const clip = clipName.toLowerCase();
  let partialMatch: AnimationGroup | null = null;
  for (const group of groups) {
    const name = group.name.trim().toLowerCase();
    if (name === clip || ["_", "-", " ", "."].some((mark) => name.endsWith(mark + clip))) {
      return group;
    }
    if (!partialMatch && name.includes(clip)) {
      partialMatch = group;
    }
  }
  return partialMatch;
}

/**
 * Writes the unit direction a cube map's texel looks along. `faceIndex` counts +X, -X, +Y, -Y, +Z,
 * -Z, and `u` and `v` run from -1 to 1 across the face.
 */
export function cubeFaceDirection(
  faceIndex: number,
  u: number,
  v: number,
  out: [number, number, number],
): void {
  let x = u;
  let y = -v;
  let z = 1;
  switch (faceIndex) {
    case 0:
      x = 1;
      z = -u;
      break;
    case 1:
      x = -1;
      z = u;
      break;
    case 2:
      y = 1;
      z = v;
      break;
    case 3:
      y = -1;
      z = -v;
      break;
    case 4:
      break;
    default:
      x = -u;
      z = -1;
      break;
  }
  const inverseLength = 1 / Math.hypot(x, y, z);
  out[0] = x * inverseLength;
  out[1] = y * inverseLength;
  out[2] = z * inverseLength;
}
