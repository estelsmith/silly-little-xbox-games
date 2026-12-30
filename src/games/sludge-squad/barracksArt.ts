import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Constants } from "@babylonjs/core/Engines/constants";
import { RenderTargetTexture } from "@babylonjs/core/Materials/Textures/renderTargetTexture";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { Scene } from "@babylonjs/core/scene";
import type { ModelInstance } from "../../shared/modelAssets.ts";
import type { CatalogModelId, ToxicModelCatalog } from "./modelCatalog.ts";
import type { CommandoClassId, MeleeWeaponId, WeaponId } from "./types.ts";

export type BarracksArtId = WeaponId | MeleeWeaponId | CommandoClassId | "frag";

const ART_WIDTH = 512;
const ART_HEIGHT = 512;
const PORTRAIT_WIDTH = 384;
const PORTRAIT_HEIGHT = 512;
/** Far below the map, on a layer the game camera never draws. */
const STUDIO_Y = -600;
const STUDIO_LAYER = 0x10000000;
const STUDIO_FOV = 0.42;
/** Give up on a model whose shaders never become ready; the HUD keeps its drawn silhouette. */
const MAX_WAIT_FRAMES = 240;

const ART_MODELS: Readonly<Record<BarracksArtId, CatalogModelId>> = {
  "assault-rifle": "assault-rifle",
  "holo-shotgun": "holo-shotgun",
  "keris-smg": "vm-smg",
  "mk110-sniper": "vm-sniper",
  "casull-revolver": "vm-sidearm",
  flamethrower: "flamethrower",
  "thumper-gl": "vm-thumper",
  "wonderboy-bat": "wonderboy-bat",
  katana: "vm-katana",
  "fire-axe": "vm-fire-axe",
  frag: "frag-grenade",
  strike: "commando-walter",
  operator: "commando-ruby",
  medic: "commando-astrid",
  defender: "commando-cato",
};

const PORTRAIT_IDS: ReadonlySet<BarracksArtId> = new Set<BarracksArtId>([
  "strike",
  "operator",
  "medic",
  "defender",
]);

interface ArtJob {
  readonly id: BarracksArtId;
  readonly portrait: boolean;
  readonly instance: ModelInstance;
  readonly target: RenderTargetTexture;
  waitedFrames: number;
}

/**
 * Takes one still of each Barracks weapon and commando from the model that is already loaded, so the
 * menu shows the real gear without any extra art files. At most one small render runs per frame, and
 * only while the Barracks is asking for a picture it does not have yet.
 */
export class BarracksArtStudio {
  private readonly images = new Map<BarracksArtId, HTMLCanvasElement>();
  private readonly failed = new Set<BarracksArtId>();
  private wanted: BarracksArtId | null = null;
  private job: ArtJob | null = null;
  private reading = false;
  private camera: UniversalCamera | null = null;
  private disposed = false;

  constructor(
    private readonly scene: Scene,
    private readonly catalog: ToxicModelCatalog,
    private readonly doc: Document,
    private readonly onReady: (id: BarracksArtId, image: HTMLCanvasElement) => void,
  ) {}

  /** Returns the finished still, or queues it and returns null. */
  request(id: BarracksArtId): HTMLCanvasElement | null {
    const image = this.images.get(id);
    if (image) {
      return image;
    }
    if (!this.failed.has(id) && this.job?.id !== id) {
      this.wanted = id;
    }
    return null;
  }

  update(): void {
    if (this.disposed || this.reading) {
      return;
    }
    if (this.job) {
      this.stepJob(this.job);
      return;
    }
    const id = this.wanted;
    if (!id) {
      return;
    }
    this.wanted = null;
    this.job = this.startJob(id);
    if (!this.job) {
      this.failed.add(id);
    }
  }

  /** Drops the stills and the camera. Called when the Barracks closes. */
  clear(): void {
    this.wanted = null;
    this.endJob();
    this.images.clear();
    this.failed.clear();
    this.camera?.dispose();
    this.camera = null;
  }

  dispose(): void {
    this.disposed = true;
    this.clear();
  }

  private startJob(id: BarracksArtId): ArtJob | null {
    const instance = this.catalog.instantiate(ART_MODELS[id], {
      namePrefix: `barracks-art-${id}`,
      freezeWorldMatrix: false,
      doNotInstantiate: true,
    });
    if (!instance) {
      return null;
    }
    const portrait = PORTRAIT_IDS.has(id);
    instance.root.position.set(0, STUDIO_Y, 0);
    const idle = instance.animationGroups.find((g) => g.name.includes("Idle"));
    if (idle) {
      idle.start(false);
      idle.goToFrame(idle.from + (idle.to - idle.from) * 0.3);
      idle.pause();
    }
    instance.root.computeWorldMatrix(true);
    const meshes = instance.root.getChildMeshes(false).filter((m) => m.getTotalVertices() > 0);
    for (const mesh of meshes) {
      mesh.layerMask = STUDIO_LAYER;
      mesh.computeWorldMatrix(true);
      mesh.skeleton?.prepare(true);
    }
    this.camera ??= createStudioCamera(this.scene);
    frameSubject(this.camera, meshes, portrait);

    const target = new RenderTargetTexture(
      `barracks-art-${id}`,
      {
        width: portrait ? PORTRAIT_WIDTH : ART_WIDTH,
        height: portrait ? PORTRAIT_HEIGHT : ART_HEIGHT,
      },
      this.scene,
      { generateMipMaps: false, type: Constants.TEXTURETYPE_HALF_FLOAT, samples: 4 },
    );
    target.clearColor = new Color4(0, 0, 0, 0);
    target.activeCamera = this.camera;
    target.renderList = meshes;
    return { id, portrait, instance, target, waitedFrames: 0 };
  }

  private stepJob(job: ArtJob): void {
    job.waitedFrames += 1;
    if (job.waitedFrames > MAX_WAIT_FRAMES) {
      this.finishJob(job, null);
      return;
    }
    let pixels: Promise<ArrayBufferView> | null;
    try {
      if (!job.target.isReadyForRendering()) {
        return;
      }
      this.scene.resetCachedMaterial();
      job.target.render();
      this.scene.resetCachedMaterial();
      pixels = job.target.readPixels();
    } catch {
      pixels = null;
    }
    if (!pixels) {
      this.finishJob(job, null);
      return;
    }
    this.reading = true;
    void pixels
      .then((data) =>
        data instanceof Float32Array ? developStill(this.doc, data, job.portrait) : null,
      )
      .catch(() => null)
      .then((image) => {
        this.reading = false;
        this.finishJob(job, image);
      });
  }

  /** Every job ends here. Without a picture its id is not tried again until the Barracks reopens. */
  private finishJob(job: ArtJob, image: HTMLCanvasElement | null): void {
    if (this.job !== job) {
      return;
    }
    this.endJob();
    if (image) {
      this.images.set(job.id, image);
      this.onReady(job.id, image);
    } else {
      this.failed.add(job.id);
    }
  }

  private endJob(): void {
    const job = this.job;
    this.job = null;
    if (job) {
      job.target.dispose();
      job.instance.dispose();
    }
  }
}

function createStudioCamera(scene: Scene): UniversalCamera {
  const camera = new UniversalCamera("barracks-art-camera", new Vector3(0, STUDIO_Y, -3), scene);
  camera.layerMask = STUDIO_LAYER;
  camera.fov = STUDIO_FOV;
  camera.minZ = 0.02;
  camera.maxZ = 40;
  return camera;
}

function frameSubject(
  camera: UniversalCamera,
  meshes: readonly AbstractMesh[],
  portrait: boolean,
): void {
  const lo = new Vector3(Infinity, Infinity, Infinity);
  const hi = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const mesh of meshes) {
    const box = mesh.getBoundingInfo().boundingBox;
    lo.minimizeInPlace(box.minimumWorld);
    hi.maximizeInPlace(box.maximumWorld);
  }
  const height = hi.y - lo.y;
  const aspect = portrait ? PORTRAIT_WIDTH / PORTRAIT_HEIGHT : ART_WIDTH / ART_HEIGHT;
  const tanHalf = Math.tan(STUDIO_FOV * 0.5);
  if (portrait) {
    // Head to thigh, seen slightly from the side.
    const focus = new Vector3((lo.x + hi.x) * 0.5, lo.y + height * 0.72, (lo.z + hi.z) * 0.5);
    const dist = (height * 0.31) / tanHalf;
    camera.position.set(focus.x + dist * 0.36, focus.y + height * 0.03, focus.z + dist * 0.93);
    camera.setTarget(focus);
    return;
  }
  const focus = Vector3.Center(lo, hi);
  const length = hi.z - lo.z;
  const need = Math.max(height * 0.62, (length * 0.56) / aspect);
  const dist = need / tanHalf + (hi.x - lo.x) * 0.5;
  camera.position.set(focus.x + dist * 0.96, focus.y + dist * 0.14, focus.z + dist * 0.24);
  camera.setTarget(focus);
}

/** Tone maps the linear HDR still, lifting dark metal so it reads on the near-black menu. */
function developStill(
  doc: Document,
  data: Float32Array,
  portrait: boolean,
): HTMLCanvasElement | null {
  const width = portrait ? PORTRAIT_WIDTH : ART_WIDTH;
  const height = portrait ? PORTRAIT_HEIGHT : ART_HEIGHT;
  const canvas = doc.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return null;
  }
  let sum = 0;
  let covered = 0;
  for (let i = 0; i < data.length; i += 4) {
    if ((data[i + 3] ?? 0) > 0.5) {
      sum += Math.min(4, Math.max(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0));
      covered += 1;
    }
  }
  if (covered === 0) {
    return null;
  }
  const exposure = Math.min(12, 0.24 / Math.max(0.002, sum / covered));
  const image = ctx.createImageData(width, height);
  const out = image.data;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const src = ((height - 1 - y) * width + x) * 4;
      const dst = (y * width + x) * 4;
      const alpha = Math.min(1, Math.max(0, data[src + 3] ?? 0));
      if (alpha <= 0) {
        continue;
      }
      for (let c = 0; c < 3; c += 1) {
        const lin = (Math.max(0, data[src + c] ?? 0) / alpha) * exposure;
        out[dst + c] = 255 * Math.pow((lin * (1 + lin / 9)) / (1 + lin), 1 / 2.2);
      }
      out[dst + 3] = alpha * 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
