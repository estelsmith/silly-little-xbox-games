import "@babylonjs/core/Meshes/instancedMesh";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { GlowLayer } from "@babylonjs/core/Layers/glowLayer";
import { ImageProcessingConfiguration } from "@babylonjs/core/Materials/imageProcessingConfiguration";
import {
  InternalTexture,
  InternalTextureSource,
} from "@babylonjs/core/Materials/Textures/internalTexture";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { RawCubeTexture } from "@babylonjs/core/Materials/Textures/rawCubeTexture";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Scene } from "@babylonjs/core/scene";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyOperationColorGrading,
  buildTwilightCubeFaces,
  collectGlowMeshes,
  getBiomeEnvironmentIntensity,
  includeMeshInGlow,
  setupPs3Environment,
  type ShadowCasterRegistrar,
} from "./environmentIbl.ts";
import type { SkyDomeBiomeId } from "./types.ts";

function averageFaceLuminance(face: Uint8Array): number {
  let sum = 0;
  const pixels = face.length / 4;
  for (let i = 0; i < face.length; i += 4) {
    const r = face[i] ?? 0;
    const g = face[i + 1] ?? 0;
    const b = face[i + 2] ?? 0;
    sum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  return pixels > 0 ? sum / pixels : 0;
}

function maxFaceLuminance(face: Uint8Array): number {
  let best = 0;
  for (let i = 0; i < face.length; i += 4) {
    const r = face[i] ?? 0;
    const g = face[i + 1] ?? 0;
    const b = face[i + 2] ?? 0;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (lum > best) {
      best = lum;
    }
  }
  return best;
}

describe("environmentIbl PS3 Twilight IBL, ACES grading & GlowLayer", () => {
  const enginesToDispose: NullEngine[] = [];

  function trackEngine(engine: NullEngine): NullEngine {
    enginesToDispose.push(engine);
    return engine;
  }

  afterEach(() => {
    for (const engine of enginesToDispose) {
      engine.dispose();
    }
    enginesToDispose.length = 0;
  });

  it("buildTwilightCubeFaces(32) returns 6 deterministic 4096-byte RGBA faces with brighter sky/horizon than ground", () => {
    const facesA = buildTwilightCubeFaces(32);
    const facesB = buildTwilightCubeFaces();

    expect(facesA).toHaveLength(6);
    expect(facesB).toHaveLength(6);

    for (let f = 0; f < 6; f += 1) {
      const faceA = facesA[f];
      const faceB = facesB[f];
      expect(faceA).toBeInstanceOf(Uint8Array);
      expect(faceA?.byteLength).toBe(32 * 32 * 4);
      expect(faceB?.byteLength).toBe(32 * 32 * 4);

      let mismatches = 0;
      let nonOpaque = 0;
      let nonFinite = 0;
      if (faceA && faceB) {
        for (let i = 0; i < faceA.length; i += 4) {
          const r = faceA[i] ?? -1;
          const g = faceA[i + 1] ?? -1;
          const b = faceA[i + 2] ?? -1;
          const a = faceA[i + 3] ?? -1;
          if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
            nonFinite += 1;
          }
          if (a !== 255) {
            nonOpaque += 1;
          }
          if (r !== faceB[i] || g !== faceB[i + 1] || b !== faceB[i + 2] || a !== faceB[i + 3]) {
            mismatches += 1;
          }
        }
      }
      expect(nonFinite).toBe(0);
      expect(nonOpaque).toBe(0);
      expect(mismatches).toBe(0);
    }

    const lumRight = averageFaceLuminance(facesA[0]);
    const lumLeft = averageFaceLuminance(facesA[1]);
    const lumZenith = averageFaceLuminance(facesA[2]);
    const lumGround = averageFaceLuminance(facesA[3]);
    const lumFront = averageFaceLuminance(facesA[4]);
    const lumBack = averageFaceLuminance(facesA[5]);

    // Zenith and all 4 horizon faces must be brighter than dark muddy forest floor bounce (-Y)
    expect(lumZenith).toBeGreaterThan(lumGround * 2);
    expect(lumRight).toBeGreaterThan(lumGround * 1.4);
    expect(lumLeft).toBeGreaterThan(lumGround * 1.4);
    expect(lumFront).toBeGreaterThan(lumGround * 1.4);
    expect(lumBack).toBeGreaterThan(lumGround * 1.4);

    // Moon glint lobe produces a bright specular hotspot on the upper hemisphere (+Y face)
    expect(maxFaceLuminance(facesA[2])).toBeGreaterThan(175);

    // Horizon faces exhibit luminous Pacific Northwest teal-slate mist (teal G/B lifted well above R)
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    const frontFace = facesA[4];
    for (let i = 0; i < frontFace.length; i += 4) {
      rSum += frontFace[i] ?? 0;
      gSum += frontFace[i + 1] ?? 0;
      bSum += frontFace[i + 2] ?? 0;
    }
    expect(gSum).toBeGreaterThan(rSum * 1.25);
    expect(bSum).toBeGreaterThan(rSum * 1.35);

    // Small size parameter clamps cleanly to at least 2×2
    const tinyFaces = buildTwilightCubeFaces(1);
    expect(tinyFaces).toHaveLength(6);
    expect(tinyFaces[0].byteLength).toBe(2 * 2 * 4);
  });

  it("safely no-ops GPU allocations under headless NullEngine and NullEngine with mock canvas", () => {
    const headlessEngine = trackEngine(new NullEngine());
    const headlessScene = new Scene(headlessEngine);

    const bundle = setupPs3Environment(headlessScene);
    expect(bundle.envTexture).toBeNull();
    expect(bundle.glowLayer).toBeNull();
    expect(headlessScene.environmentTexture).toBeNull();
    expect(headlessScene.textures).toHaveLength(0);
    expect(headlessScene.effectLayers).toHaveLength(0);

    // Default ACES filmic grading for sludge-valley is applied cleanly even headless
    const ip = headlessScene.imageProcessingConfiguration;
    expect(ip.toneMappingEnabled).toBe(true);
    expect(ip.toneMappingType).toBe(ImageProcessingConfiguration.TONEMAPPING_ACES);
    expect(ip.exposure).toBeCloseTo(1.04, 3);
    expect(ip.contrast).toBeCloseTo(1.12, 3);
    expect(ip.vignetteEnabled).toBe(true);
    expect(ip.vignetteWeight).toBeCloseTo(1.32, 3);
    expect(ip.vignetteStretch).toBeCloseTo(0.52, 3);

    expect(() => {
      bundle.dispose();
      bundle.dispose();
    }).not.toThrow();

    // NullEngine with a mock renderingCanvas (no _gl) must also stay headless-safe
    const mockCanvas = {
      width: 512,
      height: 256,
      addEventListener() {},
      removeEventListener() {},
    } as unknown as HTMLCanvasElement;
    const mockCanvasEngine = trackEngine(
      new NullEngine({
        renderWidth: 512,
        renderHeight: 256,
        textureSize: 512,
        deterministicLockstep: false,
        lockstepMaxSteps: 4,
        renderingCanvas: mockCanvas,
      }),
    );
    const mockCanvasScene = new Scene(mockCanvasEngine);
    const mockCanvasBundle = setupPs3Environment(mockCanvasScene);
    expect(mockCanvasBundle.envTexture).toBeNull();
    expect(mockCanvasBundle.glowLayer).toBeNull();
    expect(mockCanvasScene.textures).toHaveLength(0);
    mockCanvasBundle.dispose();
  });

  it("applies distinct ACES color grading presets across all 3 operations, Hub Sunset, and Cataclysm Crimson", () => {
    const engine = trackEngine(new NullEngine());
    const scene = new Scene(engine);
    const ip = scene.imageProcessingConfiguration;

    applyOperationColorGrading(scene, "sludge-valley");
    expect(ip.toneMappingEnabled).toBe(true);
    expect(ip.toneMappingType).toBe(ImageProcessingConfiguration.TONEMAPPING_ACES);
    expect(ip.vignetteEnabled).toBe(true);
    expect(ip.exposure).toBeCloseTo(1.04, 3);
    expect(ip.contrast).toBeCloseTo(1.12, 3);
    expect(ip.vignetteColor.b).toBeGreaterThan(ip.vignetteColor.r);

    // OP 02 ("red-tide"): Church of the Damned bright daylight PNW preset
    applyOperationColorGrading(scene, "red-tide");
    expect(ip.toneMappingEnabled).toBe(true);
    expect(ip.toneMappingType).toBe(ImageProcessingConfiguration.TONEMAPPING_ACES);
    expect(ip.exposure).toBeCloseTo(1.06, 3);
    expect(ip.contrast).toBeCloseTo(1.1, 3);
    expect(ip.vignetteWeight).toBeCloseTo(0.94, 3);
    expect(ip.vignetteColor.b).toBeGreaterThan(ip.vignetteColor.r);

    // OP 03 ("slob-blitz"): Bioluminescent blue sunrise preset
    applyOperationColorGrading(scene, "slob-blitz");
    expect(ip.toneMappingEnabled).toBe(true);
    expect(ip.toneMappingType).toBe(ImageProcessingConfiguration.TONEMAPPING_ACES);
    expect(ip.exposure).toBeCloseTo(1.04, 3);
    expect(ip.contrast).toBeCloseTo(1.14, 3);
    expect(ip.vignetteWeight).toBeCloseTo(1.34, 3);
    expect(ip.vignetteColor.b).toBeGreaterThan(ip.vignetteColor.r * 3);

    // Outpost Hub Sunset preset
    applyOperationColorGrading(scene, "sludge-valley", { hubMode: true });
    expect(ip.exposure).toBeCloseTo(1.04, 3);
    expect(ip.vignetteColor.r).toBeGreaterThan(ip.vignetteColor.b * 2);

    // OP 03 Cataclysm Smoky Amber-Crimson Sunset climax preset
    applyOperationColorGrading(scene, "slob-blitz", { cataclysmActive: true });
    expect(ip.exposure).toBeCloseTo(1.02, 3);
    expect(ip.contrast).toBeCloseTo(1.16, 3);
    expect(ip.vignetteWeight).toBeCloseTo(1.48, 3);
    expect(ip.vignetteColor.r).toBeGreaterThan(ip.vignetteColor.b * 4);
  });

  it("synthesizes distinct deterministic 32x32 IBL cubemap faces for all 5 SkyDomeBiomeId presets", () => {
    const allBiomes: readonly SkyDomeBiomeId[] = [
      "hub-sunset",
      "sludge-valley",
      "church-daylight",
      "motel-sunrise",
      "cataclysm-crimson",
    ];

    const avgChannel = (face: Uint8Array, channel: 0 | 1 | 2): number => {
      let sum = 0;
      for (let i = channel; i < face.length; i += 4) {
        sum += face[i] ?? 0;
      }
      return sum / (face.length / 4);
    };

    const zenithLumaByBiome = new Map<SkyDomeBiomeId, number>();
    for (const biome of allBiomes) {
      const facesA = buildTwilightCubeFaces(32, biome);
      const facesB = buildTwilightCubeFaces(32, biome);
      expect(facesA).toHaveLength(6);
      for (let f = 0; f < 6; f += 1) {
        const a = facesA[f];
        const b = facesB[f];
        expect(a?.byteLength).toBe(32 * 32 * 4);
        expect(a).toEqual(b);
      }
      const lumZenith = averageFaceLuminance(facesA[2]);
      const lumGround = averageFaceLuminance(facesA[3]);
      expect(lumZenith, `${biome} zenith should be brighter than ground`).toBeGreaterThan(
        lumGround * 1.35,
      );
      zenithLumaByBiome.set(biome, lumZenith);
    }

    // Bright daylight OP 02 has the brightest sky cubemap with cool misty PNW alpine zenith (B >= R)
    expect(zenithLumaByBiome.get("church-daylight") ?? 0).toBeGreaterThan(
      (zenithLumaByBiome.get("sludge-valley") ?? 0) + 45,
    );
    const dayZenith = buildTwilightCubeFaces(32, "church-daylight")[2];
    expect(avgChannel(dayZenith, 2)).toBeGreaterThan(avgChannel(dayZenith, 0));

    // Hub sunset horizon (+Z) is warm peach-amber (R > B)
    const hubFront = buildTwilightCubeFaces(32, "hub-sunset")[4];
    expect(avgChannel(hubFront, 0)).toBeGreaterThan(avgChannel(hubFront, 2) * 1.4);

    // Motel sunrise zenith (+Y) is deep bioluminescent cerulean blue (B > R) while +Z front carries a blazing golden sunrise hotspot
    const motelFaces = buildTwilightCubeFaces(32, "motel-sunrise");
    const motelZenith = motelFaces[2];
    const motelFront = motelFaces[4];
    expect(avgChannel(motelZenith, 2)).toBeGreaterThan(avgChannel(motelZenith, 0) * 1.8);
    expect(maxFaceLuminance(motelFront)).toBeGreaterThan(200);

    // Cataclysm crimson horizon (+Z) is apocalyptic crimson-red (R >> B)
    const cataclysmFront = buildTwilightCubeFaces(32, "cataclysm-crimson")[4];
    expect(avgChannel(cataclysmFront, 0)).toBeGreaterThan(avgChannel(cataclysmFront, 2) * 2.5);

    // Photometrically calibrated per-biome PBR environment intensities
    expect(getBiomeEnvironmentIntensity("church-daylight")).toBeCloseTo(0.92, 3);
    expect(getBiomeEnvironmentIntensity("hub-sunset")).toBeCloseTo(0.85, 3);
    expect(getBiomeEnvironmentIntensity("motel-sunrise")).toBeCloseTo(0.86, 3);
    expect(getBiomeEnvironmentIntensity("sludge-valley")).toBeCloseTo(0.78, 3);
    expect(getBiomeEnvironmentIntensity("cataclysm-crimson")).toBeCloseTo(0.82, 3);
  });

  it("initializes RawCubeTexture IBL, sphericalPolynomial, and GlowLayer on a WebGL-capable engine and disposes cleanly", () => {
    const mockCanvas = {
      width: 1280,
      height: 720,
      addEventListener() {},
      removeEventListener() {},
    } as unknown as HTMLCanvasElement;

    const engine = trackEngine(
      new NullEngine({
        renderWidth: 1280,
        renderHeight: 720,
        textureSize: 512,
        deterministicLockstep: false,
        lockstepMaxSteps: 4,
        renderingCanvas: mockCanvas,
      }),
    );

    // Simulate a WebGL-capable engine for RawCubeTexture + GlowLayer creation in Vitest
    Reflect.set(engine, "_gl", {
      UNSIGNED_BYTE: 0x1401,
      getExtension: () => null,
      getParameter: () => 0,
      isContextLost: () => false,
    });
    engine.createRawCubeTexture = (
      _data,
      size,
      format,
      type,
      generateMipMaps,
      invertY,
      samplingMode,
    ): InternalTexture => {
      const tex = new InternalTexture(engine, InternalTextureSource.Raw);
      tex.isCube = true;
      tex.width = size;
      tex.height = size;
      tex.format = format;
      tex.type = type;
      tex.generateMipMaps = generateMipMaps;
      tex.invertY = invertY;
      tex.samplingMode = samplingMode;
      tex.isReady = true;
      return tex;
    };

    const scene = new Scene(engine);
    const bundle = setupPs3Environment(scene);

    expect(bundle.envTexture).toBeInstanceOf(RawCubeTexture);
    expect(bundle.glowLayer).toBeInstanceOf(GlowLayer);
    expect(scene.environmentTexture).toBe(bundle.envTexture);
    expect(scene.environmentIntensity).toBeCloseTo(0.78, 3);
    expect(bundle.envTexture?.sphericalPolynomial).not.toBeNull();
    expect(bundle.envTexture?.gammaSpace).toBe(true);
    expect(bundle.glowLayer?.name).toBe("toxic-glow");
    expect(bundle.glowLayer?.intensity).toBeCloseTo(0.34, 3);
    expect(bundle.glowLayer?.renderingGroupId).toBe(0);
    expect(bundle.glowLayer?.blurKernelSize).toBe(12);
    expect(scene.effectLayers).toContain(bundle.glowLayer);

    // Verify strict GlowLayer allowlist via includeMeshInGlow (handles Mesh & InstancedMesh, excludes renderingGroupId 1)
    const emissiveMesh = CreateBox("glow-included", { size: 1 }, scene);
    const nonEmissiveMesh = CreateBox("glow-not-included", { size: 1 }, scene);
    const viewmodelMesh = CreateBox("glow-viewmodel", { size: 1 }, scene);
    viewmodelMesh.renderingGroupId = 1;
    const protoMesh = CreateBox("glow-proto", { size: 1 }, scene);
    const instMesh = protoMesh.createInstance("glow-inst");

    includeMeshInGlow(scene, emissiveMesh);
    includeMeshInGlow(scene, instMesh);

    expect(bundle.glowLayer?.hasMesh(emissiveMesh)).toBe(true);
    expect(bundle.glowLayer?.hasMesh(protoMesh)).toBe(true);
    expect(bundle.glowLayer?.hasMesh(nonEmissiveMesh)).toBe(false);
    expect(bundle.glowLayer?.hasMesh(viewmodelMesh)).toBe(false);

    instMesh.dispose();
    protoMesh.dispose();
    viewmodelMesh.dispose();
    nonEmissiveMesh.dispose();
    emissiveMesh.dispose();

    // Verify ShadowCasterRegistrar interface contract is structurally usable
    const registrar: ShadowCasterRegistrar = {
      registerShadowCaster() {},
      unregisterShadowCaster() {},
    };
    expect(typeof registrar.registerShadowCaster).toBe("function");
    expect(typeof registrar.unregisterShadowCaster).toBe("function");

    // Biome switches refill the one cube texture in place, so no material is marked dirty
    const envTex = bundle.envTexture;
    const lit = new StandardMaterial("lit", scene);
    let dirtyCalls = 0;
    lit.markAsDirty = () => {
      dirtyCalls += 1;
    };
    const valleySh = envTex?.sphericalPolynomial;
    let uploads = 0;
    engine.updateRawCubeTexture = () => {
      uploads += 1;
    };
    expect(bundle.setBiome?.("church-daylight")).toBe(envTex);
    expect(scene.environmentTexture).toBe(envTex);
    expect(scene.environmentIntensity).toBeCloseTo(0.92, 3);
    const daylightSh = envTex?.sphericalPolynomial;
    expect(daylightSh?.y.y).not.toBeCloseTo(valleySh?.y.y ?? 0, 3);
    expect(uploads).toBe(1);
    bundle.setBiome?.("church-daylight");
    expect(uploads).toBe(1);

    bundle.setBiome?.("motel-sunrise");
    bundle.setBiome?.("cataclysm-crimson");
    bundle.setBiome?.("hub-sunset");
    expect(uploads).toBe(4);
    expect(envTex?.sphericalPolynomial).not.toBe(daylightSh);
    expect(dirtyCalls).toBe(0);
    expect(scene.textures.filter((t) => t instanceof RawCubeTexture)).toHaveLength(1);
    lit.dispose();

    // Clean, idempotent disposal leaves zero leaked environment textures or effect layers
    bundle.dispose();
    expect(scene.environmentTexture).toBeNull();
    expect(scene.effectLayers).toHaveLength(0);
    expect(scene.textures).toHaveLength(0);
    expect(bundle.setBiome?.("hub-sunset")).toBeNull();

    expect(() => {
      bundle.dispose();
    }).not.toThrow();
    expect(scene.environmentTexture).toBeNull();
  });

  it("lists only allowlisted meshes, or instances of them, for the glow pass", () => {
    const scene = new Scene(trackEngine(new NullEngine()));
    const lamp = CreateBox("lamp", {}, scene);
    const wall = CreateBox("wall", {}, scene);
    const proto = CreateBox("proto", {}, scene);
    const instance = proto.createInstance("instance");
    const stale = CreateBox("stale", {}, scene);
    const allowlist = new Set([lamp.uniqueId, proto.uniqueId, stale.uniqueId]);
    const out = [wall, wall, wall, wall];

    // Only the first `activeLength` entries are live: Babylon keeps old meshes past the end.
    const result = collectGlowMeshes([wall, lamp, instance, stale], 3, allowlist, out);

    expect(result).toBe(out);
    expect(result.map((mesh) => mesh.name)).toEqual(["lamp", "instance"]);
  });

  it("grades the given post-process settings and leaves the scene's own settings alone", () => {
    const scene = new Scene(trackEngine(new NullEngine()));
    applyOperationColorGrading(scene, "sludge-valley");
    let sceneChanges = 0;
    scene.imageProcessingConfiguration.onUpdateParameters.add(() => {
      sceneChanges += 1;
    });
    const grading = new ImageProcessingConfiguration();
    applyOperationColorGrading(scene, "red-tide", undefined, grading);
    expect(sceneChanges).toBe(0);
    expect(grading.toneMappingEnabled).toBe(true);
    expect(grading.exposure).not.toBe(1);
  });
});
