import {
  BODY_ZONE_ORDER,
  BURIED_WARNING_THRESHOLD,
  DEFAULT_CHAMELEON_HEX,
  DEFAULT_CHAMELEON_ROUGHNESS,
  MAX_PAINT_OPS,
  POSE_META,
} from "./constants.ts";
import type {
  AabbBox,
  BodyZoneId,
  CamoEvaluation,
  ChameleonActorState,
  ChameleonPaintState,
  HidingAnchor,
  HsvColor,
  PaintLayerOp,
  PatternStampId,
  RgbColor,
  StageDefinition,
} from "./types.ts";

const ZONE_WEIGHTS: Record<BodyZoneId, number> = {
  torso: 0.3,
  head: 0.18,
  leftArm: 0.13,
  rightArm: 0.13,
  leftLeg: 0.13,
  rightLeg: 0.13,
};

const MAX_REDMEAN_DISTANCE = Math.sqrt(3 * 255 * 255 + 4 * 255 * 255 + 2 * 255 * 255); // ~764.834
const MAX_RGB_CACHE_ENTRIES = 512;
const rgbCache = new Map<string, RgbColor>();

function isUpperHexChar(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 70);
}

function isCanonicalHex(hex: string): boolean {
  return (
    hex.length === 7 &&
    hex.charCodeAt(0) === 35 &&
    isUpperHexChar(hex.charCodeAt(1)) &&
    isUpperHexChar(hex.charCodeAt(2)) &&
    isUpperHexChar(hex.charCodeAt(3)) &&
    isUpperHexChar(hex.charCodeAt(4)) &&
    isUpperHexChar(hex.charCodeAt(5)) &&
    isUpperHexChar(hex.charCodeAt(6))
  );
}

function hexNibble(code: number): number {
  return code <= 57 ? code - 48 : code - 55;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function clampByte(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round(clamp(value, 0, 255));
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Normalizes any `#RGB` or `#RRGGBB` string into uppercase `#RRGGBB`.
 * Falls back to porcelain white (`#EDEFF2`) for malformed input.
 */
export function normalizeHex(hex: string): string {
  if (isCanonicalHex(hex)) {
    return hex;
  }
  const trimmed = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
    return `#${trimmed.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed.charAt(0);
    const g = trimmed.charAt(1);
    const b = trimmed.charAt(2);
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return DEFAULT_CHAMELEON_HEX;
}

export function hexToRgb(hex: string): RgbColor {
  const cached = rgbCache.get(hex);
  if (cached !== undefined) {
    return cached;
  }
  const norm = normalizeHex(hex);
  const cachedNorm = rgbCache.get(norm);
  if (cachedNorm !== undefined) {
    return cachedNorm;
  }
  const rgb: RgbColor = {
    r: (hexNibble(norm.charCodeAt(1)) << 4) | hexNibble(norm.charCodeAt(2)),
    g: (hexNibble(norm.charCodeAt(3)) << 4) | hexNibble(norm.charCodeAt(4)),
    b: (hexNibble(norm.charCodeAt(5)) << 4) | hexNibble(norm.charCodeAt(6)),
  };
  if (rgbCache.size >= MAX_RGB_CACHE_ENTRIES) {
    const oldestKey = rgbCache.keys().next().value;
    if (oldestKey !== undefined) {
      rgbCache.delete(oldestKey);
    }
  }
  rgbCache.set(norm, rgb);
  return rgb;
}

export function rgbToHex(rgb: RgbColor): string {
  const r = clampByte(rgb.r).toString(16).padStart(2, "0");
  const g = clampByte(rgb.g).toString(16).padStart(2, "0");
  const b = clampByte(rgb.b).toString(16).padStart(2, "0");
  return `#${r}${g}${b}`.toUpperCase();
}

export function hsvToHex(h: number, s: number, v: number): string {
  const hue = (((Number.isFinite(h) ? h : 0) % 360) + 360) % 360;
  const sat = clamp(Number.isFinite(s) ? s : 0, 0, 1);
  const val = clamp(Number.isFinite(v) ? v : 0, 0, 1);

  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;

  let rp = 0;
  let gp = 0;
  let bp = 0;
  if (hue < 60) {
    rp = c;
    gp = x;
  } else if (hue < 120) {
    rp = x;
    gp = c;
  } else if (hue < 180) {
    gp = c;
    bp = x;
  } else if (hue < 240) {
    gp = x;
    bp = c;
  } else if (hue < 300) {
    rp = x;
    bp = c;
  } else {
    rp = c;
    bp = x;
  }

  return rgbToHex({
    r: (rp + m) * 255,
    g: (gp + m) * 255,
    b: (bp + m) * 255,
  });
}

export function hexToHsv(hex: string): HsvColor {
  const rgb = hexToRgb(hex);
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;

  let h = 0;
  if (delta > 0.00001) {
    if (max === r) {
      h = 60 * (((g - b) / delta) % 6);
    } else if (max === g) {
      h = 60 * ((b - r) / delta + 2);
    } else {
      h = 60 * ((r - g) / delta + 4);
    }
  }
  if (h < 0) {
    h += 360;
  }

  const s = max <= 0.00001 ? 0 : delta / max;
  return {
    h: Math.round(h * 10) / 10,
    s: Math.round(s * 1000) / 1000,
    v: Math.round(max * 1000) / 1000,
  };
}

/**
 * Perceptual redmean-weighted RGB color similarity in `[0, 1]`.
 * Returns `1` for identical colors and approaches `0` for maximally contrasting colors.
 */
export function computeColorSimilarity(hexA: string, hexB: string): number {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const rMean = (a.r + b.r) * 0.5;
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  const distSq = (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db;
  const dist = Math.sqrt(Math.max(0, distSq));
  const linear = clamp(1 - dist / MAX_REDMEAN_DISTANCE, 0, 1);
  return Math.pow(linear, 1.35);
}

function blendHex(hexA: string, hexB: string, t: number): string {
  const ratio = clamp(t, 0, 1);
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex({
    r: a.r + (b.r - a.r) * ratio,
    g: a.g + (b.g - a.g) * ratio,
    b: a.b + (b.b - a.b) * ratio,
  });
}

function jitterHex(hex: string, maxDelta: number, rand: () => number): string {
  const rgb = hexToRgb(hex);
  const offset = (): number => (rand() * 2 - 1) * maxDelta;
  return rgbToHex({
    r: rgb.r + offset(),
    g: rgb.g + offset(),
    b: rgb.b + offset(),
  });
}

export function createDefaultPaintState(): ChameleonPaintState {
  const defaultZoneHex: Record<BodyZoneId, string> = {
    head: DEFAULT_CHAMELEON_HEX,
    torso: DEFAULT_CHAMELEON_HEX,
    leftArm: DEFAULT_CHAMELEON_HEX,
    rightArm: DEFAULT_CHAMELEON_HEX,
    leftLeg: DEFAULT_CHAMELEON_HEX,
    rightLeg: DEFAULT_CHAMELEON_HEX,
  };
  const defaultZonePattern: Record<BodyZoneId, PatternStampId> = {
    head: "solid",
    torso: "solid",
    leftArm: "solid",
    rightArm: "solid",
    leftLeg: "solid",
    rightLeg: "solid",
  };
  return {
    baseHex: DEFAULT_CHAMELEON_HEX,
    zoneHex: defaultZoneHex,
    zonePattern: defaultZonePattern,
    baseZoneHex: { ...defaultZoneHex },
    baseZoneSecondaryHex: {},
    baseZonePattern: { ...defaultZonePattern },
    roughness: DEFAULT_CHAMELEON_ROUGHNESS,
    ops: [],
    revision: 1,
  };
}

export function applyPaintOp(
  state: ChameleonPaintState,
  op: PaintLayerOp,
  roughness?: number,
): ChameleonPaintState {
  const colorHex = normalizeHex(op.colorHex);
  const secondaryHex = op.secondaryHex ? normalizeHex(op.secondaryHex) : undefined;
  const sanitizedOp: PaintLayerOp = {
    ...op,
    colorHex,
    ...(secondaryHex !== undefined ? { secondaryHex } : {}),
  };

  const nextZoneHex: Record<BodyZoneId, string> = { ...state.zoneHex };
  const nextZonePattern: Record<BodyZoneId, PatternStampId> = { ...state.zonePattern };
  let nextBaseZoneHex: Record<BodyZoneId, string> = state.baseZoneHex ?? { ...state.zoneHex };
  let nextBaseZoneSecondaryHex: Partial<Record<BodyZoneId, string>> =
    state.baseZoneSecondaryHex ?? {};
  let nextBaseZonePattern: Record<BodyZoneId, PatternStampId> = state.baseZonePattern ?? {
    ...state.zonePattern,
  };
  let nextBaseHex = state.baseHex;

  const targetZones: readonly BodyZoneId[] =
    sanitizedOp.zone === "all" ? BODY_ZONE_ORDER : [sanitizedOp.zone];

  if (sanitizedOp.kind === "fill" || sanitizedOp.kind === "pattern") {
    const patternToApply: PatternStampId =
      sanitizedOp.kind === "pattern" ? (sanitizedOp.pattern ?? "solid") : "solid";
    nextBaseZoneHex = { ...nextBaseZoneHex };
    nextBaseZoneSecondaryHex = { ...nextBaseZoneSecondaryHex };
    nextBaseZonePattern = { ...nextBaseZonePattern };
    for (const zone of targetZones) {
      nextZoneHex[zone] = colorHex;
      nextZonePattern[zone] = patternToApply;
      nextBaseZoneHex[zone] = colorHex;
      nextBaseZonePattern[zone] = patternToApply;
      if (sanitizedOp.kind === "pattern" && secondaryHex !== undefined) {
        nextBaseZoneSecondaryHex[zone] = secondaryHex;
      } else {
        nextBaseZoneSecondaryHex[zone] = undefined;
      }
    }
    if (sanitizedOp.zone === "all") {
      nextBaseHex = colorHex;
    } else if (sanitizedOp.zone === "torso") {
      nextBaseHex = colorHex;
    }
  } else {
    // Freehand brush stroke smoothly shifts the painted zone's effective color
    // without overwriting the underlying per-zone base coat metadata.
    const radiusScale = clamp((sanitizedOp.radiusUv ?? 0.06) / 0.062, 0.55, 1.5);
    const blendWeight = clamp(0.28 * radiusScale, 0.16, 0.45);
    for (const zone of targetZones) {
      nextZoneHex[zone] = blendHex(nextZoneHex[zone], colorHex, blendWeight);
    }
    if (sanitizedOp.zone === "all" || sanitizedOp.zone === "torso") {
      nextBaseHex = nextZoneHex.torso;
    }
  }

  const nextRoughness =
    roughness !== undefined && Number.isFinite(roughness)
      ? clamp(roughness, 0, 0.95)
      : state.roughness;

  const combinedOps = [...state.ops, sanitizedOp];
  const boundedOps =
    combinedOps.length > MAX_PAINT_OPS
      ? combinedOps.slice(combinedOps.length - MAX_PAINT_OPS)
      : combinedOps;

  return {
    baseHex: nextBaseHex,
    zoneHex: nextZoneHex,
    zonePattern: nextZonePattern,
    baseZoneHex: nextBaseZoneHex,
    baseZoneSecondaryHex: nextBaseZoneSecondaryHex,
    baseZonePattern: nextBaseZonePattern,
    roughness: Math.round(nextRoughness * 100) / 100,
    ops: boundedOps,
    revision: state.revision + 1,
  };
}

function pointToAabbDistance(x: number, y: number, z: number, box: AabbBox): number {
  const dx = Math.max(box.minX - x, 0, x - box.maxX);
  const dy = Math.max(box.minY - y, 0, y - box.maxY);
  const dz = Math.max(box.minZ - z, 0, z - box.maxZ);
  return Math.hypot(dx, dy, dz);
}

/**
 * Computes how deeply a chameleon's bounding volume overlaps solid colliders or arena walls.
 * Returns a ratio in `[0, 1]`. Values `> 0.35` trigger the playful "BURIED TOO MUCH!" warning.
 */
export function computeBuriedRatio(
  x: number,
  y: number,
  z: number,
  pose: ChameleonActorState["pose"],
  stage: StageDefinition,
): number {
  const meta = POSE_META[pose];
  const halfR = meta.radius;
  const minX = x - halfR;
  const maxX = x + halfR;
  const minY = y;
  const maxY = y + meta.height;
  const minZ = z - halfR;
  const maxZ = z + halfR;
  const selfVolume = Math.max(0.001, (maxX - minX) * (maxY - minY) * (maxZ - minZ));

  let maxOverlapRatio = 0;

  for (const box of stage.colliders) {
    if (box.solid === false) {
      continue;
    }
    const ox = Math.min(maxX, box.maxX) - Math.max(minX, box.minX);
    if (ox <= 0) continue;
    const oy = Math.min(maxY, box.maxY) - Math.max(minY, box.minY);
    if (oy <= 0) continue;
    const oz = Math.min(maxZ, box.maxZ) - Math.max(minZ, box.minZ);
    if (oz <= 0) continue;

    const overlapVol = ox * oy * oz;
    const ratio = overlapVol / selfVolume;
    if (ratio > maxOverlapRatio) {
      maxOverlapRatio = ratio;
    }
  }

  // Check penetration past outer arena walls
  const wallPenX = Math.max(0, maxX - stage.arenaHalfW, -stage.arenaHalfW - minX);
  const wallPenZ = Math.max(0, maxZ - stage.arenaHalfD, -stage.arenaHalfD - minZ);
  if (wallPenX > 0 || wallPenZ > 0) {
    const wallRatio = Math.max(wallPenX / (halfR * 2), wallPenZ / (halfR * 2));
    maxOverlapRatio = Math.max(maxOverlapRatio, wallRatio);
  }

  return clamp(Math.round(maxOverlapRatio * 1000) / 1000, 0, 1);
}

/**
 * Evaluates how convincingly a chameleon blends with its nearest wall, prop, hiding niche,
 * or floor within `2.4m`, factoring in all 6 body zones, surface roughness, pattern stamp,
 * pose compactness/fit, and buried-collider penalty.
 */
export function evaluateCamouflage(
  chameleon: Pick<ChameleonActorState, "x" | "y" | "z" | "pose" | "wallStuck" | "paint">,
  stage: StageDefinition,
): CamoEvaluation {
  const poseMeta = POSE_META[chameleon.pose];
  const centerY = chameleon.y + poseMeta.height * 0.5;

  // 1. Floor surface (always present, slight priority bias behind nearby walls/props)
  let bestDist = Math.max(0, chameleon.y);
  let bestScore = bestDist + (chameleon.wallStuck ? 0.65 : 0.35);
  let bestColorHex = stage.floorHex;
  let bestSecondaryHex: string | undefined = stage.floorSecondaryHex;
  let bestRoughness = stage.floorRoughness;
  let bestPattern: PatternStampId = stage.floorPattern;
  let bestLabel: string | null = null;
  let bestIsWall = false;
  let bestIdealPose: ChameleonActorState["pose"] | undefined;

  // 2. Arena perimeter walls
  const wallDistX = stage.arenaHalfW - Math.abs(chameleon.x);
  const wallDistZ = stage.arenaHalfD - Math.abs(chameleon.z);
  const nearestWallDist = Math.max(0, Math.min(wallDistX, wallDistZ));
  if (nearestWallDist <= 2.4) {
    const score = nearestWallDist + (chameleon.wallStuck ? -0.35 : 0.1);
    if (score < bestScore) {
      bestDist = nearestWallDist;
      bestScore = score;
      bestColorHex = stage.wallHex;
      bestSecondaryHex = stage.wallSecondaryHex;
      bestRoughness = stage.wallRoughness;
      bestPattern = stage.wallPattern;
      bestLabel = null;
      bestIsWall = true;
      bestIdealPose = undefined;
    }
  }

  // 3. Stage colliders (alcoves, brick walls, hay stacks, furniture, picture frames)
  for (const box of stage.colliders) {
    const dist = pointToAabbDistance(chameleon.x, centerY, chameleon.z, box);
    if (dist <= 2.4) {
      const score = dist + (chameleon.wallStuck && box.wallStickable ? -0.45 : -0.05);
      if (score < bestScore) {
        bestDist = dist;
        bestScore = score;
        bestColorHex = box.colorHex;
        bestSecondaryHex = box.secondaryHex;
        bestRoughness = box.roughness;
        bestPattern = box.pattern;
        bestLabel = box.surfaceLabel;
        bestIsWall = false;
        bestIdealPose = undefined;
      }
    }
  }

  // 4. Stage 3D props (balloons, cows, grand piano, armchairs, columns, coat racks)
  for (const prop of stage.props) {
    const propRadius = 0.65 * prop.scale;
    const rawDist = Math.hypot(
      chameleon.x - prop.x,
      (centerY - (prop.y + 0.65)) * 0.65,
      chameleon.z - prop.z,
    );
    const dist = Math.max(0, rawDist - propRadius);
    if (dist <= 2.4) {
      const score = dist - 0.12;
      if (score < bestScore) {
        bestDist = dist;
        bestScore = score;
        bestColorHex = prop.colorHex;
        bestSecondaryHex = undefined;
        bestRoughness = prop.roughness;
        bestPattern = "solid";
        bestLabel = prop.surfaceLabel;
        bestIsWall = false;
        bestIdealPose = undefined;
      }
    }
  }

  // 5. Curated hiding anchors (strongest match when tucked into a signature hiding niche)
  let matchedAnchorPose: ChameleonActorState["pose"] | null = null;
  for (const anchor of stage.hidingAnchors) {
    const dist = Math.hypot(
      chameleon.x - anchor.x,
      (chameleon.y - anchor.y) * 0.75,
      chameleon.z - anchor.z,
    );
    if (dist <= 1.65) {
      if (matchedAnchorPose === null || dist < 0.85) {
        matchedAnchorPose = anchor.idealPose;
      }
      const score = dist - 0.25;
      if (score < bestScore) {
        bestDist = dist;
        bestScore = score;
        bestColorHex = anchor.surfaceHex;
        bestSecondaryHex = anchor.secondaryHex;
        bestRoughness = anchor.surfaceRoughness;
        bestPattern = anchor.surfacePattern;
        bestLabel = anchor.label;
        bestIsWall = false;
        bestIdealPose = anchor.idealPose;
      }
    }
  }

  // Weighted color similarity across all 6 body zones
  let weightedColorSim = 0;
  let matchingPatternWeight = 0;
  let solidPatternWeight = 0;

  for (const zone of BODY_ZONE_ORDER) {
    const w = ZONE_WEIGHTS[zone];
    const zHex = chameleon.paint.zoneHex[zone];
    const zPat = chameleon.paint.zonePattern[zone];
    let sim = computeColorSimilarity(zHex, bestColorHex);
    if (bestSecondaryHex) {
      const secSim = computeColorSimilarity(zHex, bestSecondaryHex);
      if (zPat === bestPattern && bestPattern !== "solid") {
        sim = Math.max(sim, sim * 0.65 + secSim * 0.35 + 0.05);
      } else {
        sim = Math.max(sim, secSim * 0.94);
      }
    }
    weightedColorSim += clamp(sim, 0, 1) * w;

    if (zPat === bestPattern) {
      matchingPatternWeight += w;
    }
    if (zPat === "solid") {
      solidPatternWeight += w;
    }
  }

  const colorMatchPercent = Math.round(clamp(weightedColorSim, 0, 1) * 100);

  const roughDiff = Math.abs(chameleon.paint.roughness - bestRoughness);
  const roughnessMatchPercent = Math.round(clamp(1 - roughDiff / 0.95, 0, 1) * 100);

  let patternBonusRatio: number;
  if (bestPattern === "solid") {
    patternBonusRatio = 0.72 + 0.28 * solidPatternWeight;
  } else {
    patternBonusRatio =
      0.42 + 0.58 * matchingPatternWeight + 0.14 * solidPatternWeight * (1 - matchingPatternWeight);
  }
  const patternBonusPercent = Math.round(clamp(patternBonusRatio, 0, 1) * 100);

  // Pose silhouette fit
  let poseFit = poseMeta.compactness;
  const preferredPose = bestIdealPose ?? matchedAnchorPose;
  if (preferredPose !== null && chameleon.pose === preferredPose) {
    poseFit = Math.max(poseFit, 0.98);
  } else if (chameleon.wallStuck && chameleon.pose === "wall-hug") {
    poseFit = Math.max(poseFit, 0.96);
  } else if (chameleon.pose === "stand" && bestDist > 1.2) {
    poseFit = Math.min(poseFit, 0.22);
  }
  const poseFitPercent = Math.round(clamp(poseFit, 0, 1) * 100);

  const buriedRatio = computeBuriedRatio(
    chameleon.x,
    chameleon.y,
    chameleon.z,
    chameleon.pose,
    stage,
  );
  const isBuriedWarning = buriedRatio > BURIED_WARNING_THRESHOLD;

  const rawTotal =
    colorMatchPercent * 0.58 +
    roughnessMatchPercent * 0.17 +
    patternBonusPercent * 0.1 +
    poseFitPercent * 0.15 -
    (isBuriedWarning ? 12 : 0);

  const nearestSurfaceLabel =
    bestLabel ?? (bestIsWall ? `${stage.name} Wall` : `${stage.name} Floor`);

  return {
    totalPercent: Math.round(clamp(rawTotal, 0, 100)),
    colorMatchPercent,
    roughnessMatchPercent,
    patternBonusPercent,
    poseFitPercent,
    nearestSurfaceLabel,
    nearestSurfaceHex: normalizeHex(bestColorHex),
    buriedRatio,
    isBuriedWarning,
  };
}

/**
 * Deterministically generates an AI Chameleon's paint coat for a chosen `HidingAnchor`
 * across three comedic/strategic skill tiers:
 * - `"sloppy"`: hilarious half-finished or wrong-gloss disguise (easy to spot, fun gag)
 * - `"clever"`: solid blend with subtle color/limb drift
 * - `"master"`: near-seamless color, roughness, and pattern match
 */
export function generateAiChameleonPaint(
  anchor: HidingAnchor,
  tier: "sloppy" | "clever" | "master",
  seed: number,
): ChameleonPaintState {
  const rand = mulberry32(seed);
  let paint = createDefaultPaintState();

  if (tier === "master") {
    const mainHex = jitterHex(anchor.surfaceHex, 8, rand);
    const secHex = anchor.secondaryHex ? jitterHex(anchor.secondaryHex, 10, rand) : undefined;
    const rough = clamp(anchor.surfaceRoughness + (rand() * 2 - 1) * 0.05, 0, 0.95);
    paint = applyPaintOp(
      paint,
      {
        kind: anchor.surfacePattern === "solid" ? "fill" : "pattern",
        zone: "all",
        colorHex: mainHex,
        ...(secHex !== undefined ? { secondaryHex: secHex } : {}),
        pattern: anchor.surfacePattern,
      },
      rough,
    );
    return paint;
  }

  if (tier === "clever") {
    const mainHex = jitterHex(anchor.surfaceHex, 24, rand);
    const secHex = anchor.secondaryHex ? jitterHex(anchor.secondaryHex, 24, rand) : undefined;
    const rough = clamp(anchor.surfaceRoughness + (rand() * 2 - 1) * 0.15, 0, 0.95);
    paint = applyPaintOp(
      paint,
      {
        kind: anchor.surfacePattern === "solid" ? "fill" : "pattern",
        zone: "all",
        colorHex: mainHex,
        ...(secHex !== undefined ? { secondaryHex: secHex } : {}),
        pattern: anchor.surfacePattern,
      },
      rough,
    );
    // One limb slightly mismatched for attentive seekers to notice
    const quirkZone = BODY_ZONE_ORDER[Math.floor(rand() * BODY_ZONE_ORDER.length)] ?? "leftArm";
    paint = applyPaintOp(paint, {
      kind: "fill",
      zone: quirkZone,
      colorHex: jitterHex(mainHex, 42, rand),
    });
    return paint;
  }

  // "sloppy" — funny incomplete disguise (e.g., forgot to paint head/legs or slapped smiley on)
  const rough = anchor.surfaceRoughness > 0.5 ? 0.12 : 0.88; // intentionally mismatched sheen
  const bodyHex = jitterHex(anchor.surfaceHex, 48, rand);
  paint = applyPaintOp(
    paint,
    {
      kind: "pattern",
      zone: "torso",
      colorHex: bodyHex,
      secondaryHex: DEFAULT_CHAMELEON_HEX,
      pattern: rand() > 0.45 ? "smiley" : "spots",
    },
    rough,
  );
  paint = applyPaintOp(paint, {
    kind: "fill",
    zone: "leftArm",
    colorHex: bodyHex,
  });
  paint = applyPaintOp(paint, {
    kind: "fill",
    zone: "rightArm",
    colorHex: bodyHex,
  });
  // Leave head & legs glaringly porcelain-white (or neon tint)
  if (rand() > 0.5) {
    paint = applyPaintOp(paint, {
      kind: "fill",
      zone: "head",
      colorHex: "#E821A5",
    });
  }
  return paint;
}
