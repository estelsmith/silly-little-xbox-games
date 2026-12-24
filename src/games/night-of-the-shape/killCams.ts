export type KillCamVariant =
  "rib-lift" | "head-tilt-slash" | "back-lunge" | "sedan-slam" | "wall-pin";

export const STANDARD_KILL_CAM_VARIANTS: readonly KillCamVariant[] = [
  "rib-lift",
  "head-tilt-slash",
  "back-lunge",
];

export const KILL_CAM_VARIANTS: readonly KillCamVariant[] = [
  "rib-lift",
  "head-tilt-slash",
  "back-lunge",
  "sedan-slam",
  "wall-pin",
];

export interface KillCamTiming {
  readonly durationSec: number;
  readonly primaryImpactProgress: number;
  readonly secondaryImpactProgress: number;
}

export const KILL_CAM_TIMINGS: Readonly<Record<KillCamVariant, KillCamTiming>> = {
  "rib-lift": {
    durationSec: 2.35,
    primaryImpactProgress: 0.17,
    secondaryImpactProgress: 0.66,
  },
  "head-tilt-slash": {
    durationSec: 2.15,
    primaryImpactProgress: 0.34,
    secondaryImpactProgress: 0.45,
  },
  "back-lunge": {
    durationSec: 2.2,
    primaryImpactProgress: 0.28,
    secondaryImpactProgress: 0.56,
  },
  "sedan-slam": {
    durationSec: 2.35,
    primaryImpactProgress: 0.24,
    secondaryImpactProgress: 0.54,
  },
  "wall-pin": {
    durationSec: 2.55,
    primaryImpactProgress: 0.3,
    secondaryImpactProgress: 0.72,
  },
};

export interface KillCamState {
  readonly variant: KillCamVariant;
  readonly targetId: string;
  readonly targetName: string;
  readonly killerX: number;
  readonly killerZ: number;
  readonly killerYaw: number;
  readonly victimStartX: number;
  readonly victimStartZ: number;
  readonly victimStartYaw: number;
  readonly anchorX?: number;
  readonly anchorZ?: number;
  readonly anchorY?: number;
  readonly anchorYaw?: number;
  elapsedSec: number;
  readonly durationSec: number;
  primaryImpactFired: boolean;
  secondaryImpactFired: boolean;
  readonly triggerVictoryOnEnd: boolean;
}

export interface KillCamCharacterPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly bodyPitchX: number;
  readonly torsoX: number;
  readonly torsoY: number;
  readonly headX: number;
  readonly headY: number;
  readonly headZ: number;
  readonly armLeftX: number;
  readonly armLeftZ: number;
  readonly armRightX: number;
  readonly armRightY: number;
  readonly armRightZ: number;
  readonly legLeftX: number;
  readonly legRightX: number;
  readonly slashTrailAlpha: number;
}

interface KillCamCameraGoal {
  readonly originX: number;
  readonly originZ: number;
  readonly desiredX: number;
  readonly desiredY: number;
  readonly desiredZ: number;
  readonly lookX: number;
  readonly lookY: number;
  readonly lookZ: number;
}

export interface KillCamFramePose {
  readonly progress: number;
  readonly killer: KillCamCharacterPose;
  readonly victim: KillCamCharacterPose;
  readonly camera: KillCamCameraGoal;
}

function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

function smoothstep(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

function easeOutCubic(t: number): number {
  const c = clamp01(t);
  const inv = 1 - c;
  return 1 - inv * inv * inv;
}

function easeInQuad(t: number): number {
  const c = clamp01(t);
  return c * c;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

const TWO_PI = Math.PI * 2;

function wrapRad(angle: number): number {
  if (!Number.isFinite(angle)) {
    return 0;
  }
  const shifted = (angle + Math.PI) % TWO_PI;
  return (shifted < 0 ? shifted + TWO_PI : shifted) - Math.PI;
}

function lerpRad(a: number, b: number, t: number): number {
  return wrapRad(a + wrapRad(b - a) * clamp01(t));
}

export function getKillCamProgress(cam: KillCamState): number {
  if (cam.durationSec <= 0) {
    return 1;
  }
  return clamp01(cam.elapsedSec / cam.durationSec);
}

function buildRibLiftPose(cam: KillCamState, p: number): KillCamFramePose {
  const fwdX = Math.sin(cam.killerYaw);
  const fwdZ = Math.cos(cam.killerYaw);
  const rightX = Math.cos(cam.killerYaw);
  const rightZ = -Math.sin(cam.killerYaw);

  // Victim stands directly in front of The Shape (~0.66m) facing him in shock
  const holdX = cam.killerX + fwdX * 0.66;
  const holdZ = cam.killerZ + fwdZ * 0.66;
  const faceKillerYaw = wrapRad(cam.killerYaw + Math.PI);
  // Shift Shape slightly left (-right * 0.20) so right knife shoulder aligns cleanly with victim's center ribs
  // without twisting the pre-bent elbow sideways/downward!
  const alignedKillerX = cam.killerX - rightX * 0.2;
  const alignedKillerZ = cam.killerZ - rightZ * 0.2;

  let victimX = holdX;
  let victimY = 0;
  let victimZ = holdZ;
  let victimYaw = faceKillerYaw;
  let victimPitchX = 0;
  let victimTorsoX = 0;
  let victimArmLX = 0;
  let victimArmLZ = 0;
  let victimArmRX = 0;
  let victimArmRZ = 0;
  let victimLegLX = 0;
  let victimLegRX = 0;

  let killerArmLX: number;
  let killerArmRX: number;
  let killerArmRZ: number;
  let killerTorsoX = 0.04;
  let killerTorsoY = 0;
  let killerHeadZ = 0;

  if (p < 0.22) {
    // Phase 1: Grab collar with left hand & thrust kitchen knife cleanly forward-upward into ribs
    const t = smoothstep(p / 0.22);
    victimX = lerp(cam.victimStartX, holdX, t);
    victimZ = lerp(cam.victimStartZ, holdZ, t);
    victimYaw = lerpRad(cam.victimStartYaw, faceKillerYaw, t);
    killerArmLX = lerp(0, -1.35, t);
    killerArmRX = lerp(-0.15, -0.58, easeOutCubic(t));
    killerArmRZ = lerp(-0.18, 0, t);
    killerTorsoX = lerp(0.04, 0.08, t);
    victimTorsoX = lerp(0, -0.16, t);
    victimArmLX = lerp(0, -0.85, t);
    victimArmRX = lerp(0, -0.85, t);
  } else if (p < 0.62) {
    // Phase 2: The classic Myers rib-lift — elbow low, forearm thrusting UPWARD into ribs while hoisting victim 0.52m aloft
    const t = smoothstep((p - 0.22) / 0.4);
    victimY = lerp(0, 0.52, easeOutCubic(t));
    const kick = Math.sin((p - 0.22) * 26) * (1 - t * 0.65);
    victimLegLX = 0.22 + kick * 0.36;
    victimLegRX = 0.22 - kick * 0.36;
    victimTorsoX = -0.18 - t * 0.08;
    victimArmLX = -0.95 + kick * 0.16;
    victimArmRX = -0.95 - kick * 0.16;
    victimArmLZ = 0.32;
    victimArmRZ = -0.32;

    killerArmLX = lerp(-1.35, -1.92, easeOutCubic(t));
    killerArmRX = lerp(-0.58, -0.94, easeOutCubic(t));
    killerArmRZ = 0;
    killerTorsoX = lerp(0.08, -0.04, t);
    // Iconic cold Myers head tilt studying victim aloft
    killerHeadZ = lerp(0, 0.3, smoothstep((p - 0.32) / 0.28));
  } else if (p < 0.76) {
    // Phase 3: Hold aloft briefly, then rip knife free to the side
    const t = smoothstep((p - 0.62) / 0.14);
    victimY = lerp(0.52, 0.46, t);
    victimLegLX = 0.28;
    victimLegRX = 0.18;
    victimTorsoX = -0.24;
    victimArmLX = -0.7;
    victimArmRX = -0.7;
    victimArmLZ = 0.4;
    victimArmRZ = -0.4;

    killerArmLX = lerp(-1.92, -1.45, t);
    killerArmRX = lerp(-0.94, -0.35, easeOutCubic(t));
    killerArmRZ = lerp(0, -0.48, t);
    killerTorsoY = lerp(0, 0.28, t);
    killerHeadZ = 0.3;
  } else {
    // Phase 4: Victim drops & crumples lifelessly to pavement
    const t = (p - 0.76) / 0.24;
    const drop = easeInQuad(Math.min(1, t * 1.45));
    const fallRot = smoothstep(t);
    victimX = holdX + fwdX * (fallRot * 0.3);
    victimZ = holdZ + fwdZ * (fallRot * 0.3);
    victimY = lerp(0.46, 0.16, drop);
    victimPitchX = lerp(0, -(Math.PI / 2 - 0.08), fallRot);
    victimArmLZ = 0.48;
    victimArmRZ = -0.48;

    const relax = smoothstep(t);
    killerArmLX = lerp(-1.45, -0.05, relax);
    killerArmRX = lerp(-0.35, -0.26, relax);
    killerArmRZ = lerp(-0.48, -0.2, relax);
    killerTorsoY = lerp(0.28, 0, relax);
    killerHeadZ = lerp(0.3, 0.14, relax);
  }

  // Low-angle dramatic side-3/4 dolly camera highlighting the silhouette lifted off the ground
  const midX = (alignedKillerX + holdX) * 0.5;
  const midZ = (alignedKillerZ + holdZ) * 0.5;
  const arcAngle = lerp(-0.22, 0.16, p);
  const sideSign = 1;
  const camFwd = Math.sin(arcAngle) * 1.45 + 0.55;
  const camSide = sideSign * (2.95 - p * 0.25);

  return {
    progress: p,
    killer: {
      x: alignedKillerX,
      y: 0,
      z: alignedKillerZ,
      yaw: cam.killerYaw,
      bodyPitchX: 0,
      torsoX: killerTorsoX,
      torsoY: killerTorsoY,
      headX: p > 0.22 && p < 0.76 ? -0.18 : 0,
      headY: 0,
      headZ: killerHeadZ,
      armLeftX: killerArmLX,
      armLeftZ: 0,
      armRightX: killerArmRX,
      armRightY: 0,
      armRightZ: killerArmRZ,
      legLeftX: -0.08,
      legRightX: 0.08,
      slashTrailAlpha: 0,
    },
    victim: {
      x: victimX,
      y: victimY,
      z: victimZ,
      yaw: victimYaw,
      bodyPitchX: victimPitchX,
      torsoX: victimTorsoX,
      torsoY: 0,
      headX: -0.12,
      headY: 0,
      headZ: 0,
      armLeftX: victimArmLX,
      armLeftZ: victimArmLZ,
      armRightX: victimArmRX,
      armRightY: 0,
      armRightZ: victimArmRZ,
      legLeftX: victimLegLX,
      legRightX: victimLegRX,
      slashTrailAlpha: 0,
    },
    camera: {
      originX: midX,
      originZ: midZ,
      desiredX: midX + rightX * camSide + fwdX * camFwd,
      desiredY: lerp(1.38, 1.55, smoothstep(p)),
      desiredZ: midZ + rightZ * camSide + fwdZ * camFwd,
      lookX: midX,
      lookY: lerp(1.32, 1.62, Math.sin(p * Math.PI)),
      lookZ: midZ,
    },
  };
}

function buildHeadTiltSlashPose(cam: KillCamState, p: number): KillCamFramePose {
  const fwdX = Math.sin(cam.killerYaw);
  const fwdZ = Math.cos(cam.killerYaw);
  const rightX = Math.cos(cam.killerYaw);
  const rightZ = -Math.sin(cam.killerYaw);

  const standX = cam.killerX + fwdX * 0.66;
  const standZ = cam.killerZ + fwdZ * 0.66;
  const faceKillerYaw = wrapRad(cam.killerYaw + Math.PI);

  let victimX: number;
  let victimY = 0;
  let victimZ: number;
  let victimYaw: number;
  let victimPitchX = 0;
  let victimTorsoX = 0;
  let victimHeadY = 0;
  let victimArmLX = 0;
  let victimArmRX = 0;

  let killerArmLX = 0;
  let killerArmRX: number;
  let killerArmRY = 0;
  let killerArmRZ: number;
  let killerTorsoX = 0.04;
  let killerTorsoY = 0;
  let killerHeadZ = 0;

  if (p < 0.26) {
    // Phase 1: Spin victim around by the shoulder while drawing the kitchen knife back & high
    const t = smoothstep(p / 0.26);
    victimX = lerp(cam.victimStartX, standX, t);
    victimZ = lerp(cam.victimStartZ, standZ, t);
    victimYaw = lerpRad(cam.victimStartYaw, faceKillerYaw, easeOutCubic(t));
    victimHeadY = lerp(0.55, 0, t);
    victimArmLX = lerp(0, -1.15, t);
    victimArmRX = lerp(0, -1.05, t);

    killerArmLX = lerp(0, -1.25, t);
    killerArmRX = lerp(-0.3, -1.55, easeOutCubic(t));
    killerArmRZ = lerp(-0.2, 0, t);
    killerTorsoY = lerp(0, -0.42, t);
  } else if (p < 0.48) {
    // Phase 2: Fast close-range diagonal slash straight across the victim's chest
    const t = easeOutCubic((p - 0.26) / 0.22);
    victimYaw = faceKillerYaw;
    victimX = standX + fwdX * (t * 0.24);
    victimZ = standZ + fwdZ * (t * 0.24);
    victimTorsoX = lerp(0, -0.34, t);
    victimArmLX = -1.2;
    victimArmRX = -1.2;

    killerArmLX = lerp(-1.25, -0.35, t);
    killerArmRX = lerp(-1.55, -0.42, t);
    killerArmRY = lerp(-0.15, 0.35, t);
    killerArmRZ = 0;
    killerTorsoX = lerp(0.04, 0.18, t);
    killerTorsoY = lerp(-0.42, 0.52, t);
  } else if (p < 0.74) {
    // Phase 3: Victim staggers back and drops flat onto their back
    const t = smoothstep((p - 0.48) / 0.26);
    victimYaw = faceKillerYaw;
    victimX = standX + fwdX * lerp(0.24, 0.72, t);
    victimZ = standZ + fwdZ * lerp(0.24, 0.72, t);
    victimY = lerp(0, 0.16, t);
    victimPitchX = lerp(0, -(Math.PI / 2 - 0.06), easeInQuad(t));
    victimArmLX = lerp(-1.2, -0.2, t);
    victimArmRX = lerp(-1.2, -0.2, t);

    killerArmLX = lerp(-0.35, 0, t);
    killerArmRX = lerp(-0.42, -0.26, t);
    killerArmRY = lerp(0.35, 0, t);
    killerArmRZ = lerp(0, -0.2, t);
    killerTorsoX = lerp(0.18, 0.04, t);
    killerTorsoY = lerp(0.52, 0, t);
  } else {
    // Phase 4: Cold Myers close-up head tilt gazing down at victim
    const t = smoothstep((p - 0.74) / 0.26);
    victimYaw = faceKillerYaw;
    victimX = standX + fwdX * 0.72;
    victimZ = standZ + fwdZ * 0.72;
    victimY = 0.16;
    victimPitchX = -(Math.PI / 2 - 0.06);

    killerArmRX = -0.26;
    killerArmRZ = -0.2;
    killerHeadZ = lerp(0, -0.34, t);
  }

  // Front-3/4 camera that smoothly pushes closer onto The Shape's white mask for the head tilt
  const push = smoothstep((p - 0.5) / 0.5);
  const camFwd = lerp(2.85, 1.95, push);
  const camSide = lerp(-1.45, -0.78, push);

  return {
    progress: p,
    killer: {
      x: cam.killerX,
      y: 0,
      z: cam.killerZ,
      yaw: cam.killerYaw,
      bodyPitchX: 0,
      torsoX: killerTorsoX,
      torsoY: killerTorsoY,
      headX: p > 0.65 ? 0.18 : 0,
      headY: 0,
      headZ: killerHeadZ,
      armLeftX: killerArmLX,
      armLeftZ: 0,
      armRightX: killerArmRX,
      armRightY: killerArmRY,
      armRightZ: killerArmRZ,
      legLeftX: 0.06,
      legRightX: -0.06,
      slashTrailAlpha: 0,
    },
    victim: {
      x: victimX,
      y: victimY,
      z: victimZ,
      yaw: victimYaw,
      bodyPitchX: victimPitchX,
      torsoX: victimTorsoX,
      torsoY: 0,
      headX: 0,
      headY: victimHeadY,
      headZ: 0,
      armLeftX: victimArmLX,
      armLeftZ: 0.35,
      armRightX: victimArmRX,
      armRightY: 0,
      armRightZ: -0.35,
      legLeftX: 0,
      legRightX: 0,
      slashTrailAlpha: 0,
    },
    camera: {
      originX: cam.killerX,
      originZ: cam.killerZ,
      desiredX: cam.killerX + fwdX * camFwd + rightX * camSide,
      desiredY: lerp(1.62, 1.56, push),
      desiredZ: cam.killerZ + fwdZ * camFwd + rightZ * camSide,
      lookX: cam.killerX + fwdX * lerp(0.45, 0.05, push),
      lookY: lerp(1.36, 1.66, push),
      lookZ: cam.killerZ + fwdZ * lerp(0.45, 0.05, push),
    },
  };
}

function buildBackLungePose(cam: KillCamState, p: number): KillCamFramePose {
  const fwdX = Math.sin(cam.killerYaw);
  const fwdZ = Math.cos(cam.killerYaw);
  const rightX = Math.cos(cam.killerYaw);
  const rightZ = -Math.sin(cam.killerYaw);

  const pinX = cam.killerX + fwdX * 0.56;
  const pinZ = cam.killerZ + fwdZ * 0.56;
  const alignedKillerX = cam.killerX - rightX * 0.16;
  const alignedKillerZ = cam.killerZ - rightZ * 0.16;

  let victimX = pinX;
  let victimY = 0;
  let victimZ = pinZ;
  let victimPitchX = 0;
  let victimTorsoX = 0;
  let victimArmLX = 0;
  let victimArmRX = 0;

  let killerX = alignedKillerX;
  let killerZ = alignedKillerZ;
  let killerArmLX: number;
  let killerArmRX: number;
  let killerArmRZ: number;
  let killerTorsoX = 0.06;
  let killerTorsoY: number;
  let killerHeadZ = 0;

  if (p < 0.26) {
    // Phase 1: Clamp victim from behind & draw blade back cleanly at waist level
    const t = smoothstep(p / 0.26);
    victimX = lerp(cam.victimStartX, pinX, t);
    victimZ = lerp(cam.victimStartZ, pinZ, t);
    killerArmLX = lerp(0, -1.25, t);
    killerArmRX = lerp(-0.25, -0.28, t);
    killerArmRZ = lerp(-0.2, -0.32, t);
    killerTorsoY = lerp(0, -0.3, t);
    victimArmLX = lerp(0, -0.5, t);
    victimArmRX = lerp(0, -0.5, t);
  } else if (p < 0.54) {
    // Phase 2: Deep back-rib thrust — elbow low, forearm thrusting cleanly UPWARD into back ribs!
    const t = easeOutCubic((p - 0.26) / 0.28);
    killerArmLX = -1.28;
    killerArmRX = lerp(-0.28, -0.88, t);
    killerArmRZ = lerp(-0.32, 0, t);
    killerTorsoX = lerp(0.06, 0.14, t);
    killerTorsoY = lerp(-0.3, 0.24, t);
    killerHeadZ = lerp(0, 0.2, t);

    victimY = Math.sin(t * Math.PI * 0.7) * 0.22;
    victimTorsoX = lerp(0, -0.36, t);
    victimArmLX = lerp(-0.5, -1.45, t);
    victimArmRX = lerp(-0.5, -1.45, t);
  } else if (p < 0.74) {
    // Phase 3: Yank blade out & shove victim forward
    const t = smoothstep((p - 0.54) / 0.2);
    killerArmLX = lerp(-1.28, -0.95, t);
    killerArmRX = lerp(-0.88, -0.32, t);
    killerArmRZ = lerp(0, -0.48, t);
    killerTorsoY = lerp(0.24, -0.18, t);
    killerHeadZ = 0.2;

    victimX = pinX + fwdX * (t * 0.45);
    victimZ = pinZ + fwdZ * (t * 0.45);
    victimY = lerp(0.18, 0, t);
    victimTorsoX = lerp(-0.36, 0.25, t);
  } else {
    // Phase 4: Victim pitches face-down onto the street; Shape steps back coldly
    const t = smoothstep((p - 0.74) / 0.26);
    victimX = pinX + fwdX * lerp(0.45, 0.72, t);
    victimZ = pinZ + fwdZ * lerp(0.45, 0.72, t);
    victimY = lerp(0, 0.16, t);
    victimPitchX = lerp(0, Math.PI / 2 - 0.06, easeInQuad(t));
    victimTorsoX = 0.2;

    killerX = alignedKillerX - fwdX * (t * 0.25);
    killerZ = alignedKillerZ - fwdZ * (t * 0.25);
    killerArmLX = lerp(-0.95, 0, t);
    killerArmRX = lerp(-0.5, -0.26, t);
    killerArmRZ = lerp(-0.68, -0.2, t);
    killerTorsoX = lerp(0.18, 0.03, t);
    killerTorsoY = lerp(-0.18, 0, t);
    killerHeadZ = lerp(0.2, 0.1, t);
  }

  // Sweeping side-profile tracking shot orbiting ~35° around the ambush
  const midX = (cam.killerX + pinX) * 0.5;
  const midZ = (cam.killerZ + pinZ) * 0.5;
  const orbit = lerp(-0.45, 0.25, p);
  const dist = 3.15;
  const camSide = -Math.cos(orbit) * dist;
  const camFwd = Math.sin(orbit) * dist + 0.35;

  return {
    progress: p,
    killer: {
      x: killerX,
      y: 0,
      z: killerZ,
      yaw: cam.killerYaw,
      bodyPitchX: 0,
      torsoX: killerTorsoX,
      torsoY: killerTorsoY,
      headX: 0.05,
      headY: 0,
      headZ: killerHeadZ,
      armLeftX: killerArmLX,
      armLeftZ: 0.18,
      armRightX: killerArmRX,
      armRightY: 0,
      armRightZ: killerArmRZ,
      legLeftX: -0.1,
      legRightX: 0.1,
      slashTrailAlpha: 0,
    },
    victim: {
      x: victimX,
      y: victimY,
      z: victimZ,
      yaw: cam.killerYaw,
      bodyPitchX: victimPitchX,
      torsoX: victimTorsoX,
      torsoY: 0,
      headX: -0.18,
      headY: 0,
      headZ: 0,
      armLeftX: victimArmLX,
      armLeftZ: 0.38,
      armRightX: victimArmRX,
      armRightY: 0,
      armRightZ: -0.38,
      legLeftX: 0.06,
      legRightX: -0.06,
      slashTrailAlpha: 0,
    },
    camera: {
      originX: midX,
      originZ: midZ,
      desiredX: midX + rightX * camSide + fwdX * camFwd,
      desiredY: lerp(1.52, 1.44, p),
      desiredZ: midZ + rightZ * camSide + fwdZ * camFwd,
      lookX: midX + fwdX * 0.25,
      lookY: lerp(1.36, 1.15, smoothstep((p - 0.65) / 0.35)),
      lookZ: midZ + fwdZ * 0.25,
    },
  };
}

function buildSedanSlamPose(cam: KillCamState, p: number): KillCamFramePose {
  const fwdX = Math.sin(cam.killerYaw);
  const fwdZ = Math.cos(cam.killerYaw);
  const rightX = Math.cos(cam.killerYaw);
  const rightZ = -Math.sin(cam.killerYaw);

  const carYaw = cam.anchorYaw ?? wrapRad(cam.killerYaw + Math.PI / 2);
  const carFwdX = Math.sin(carYaw);
  const carFwdZ = Math.cos(carYaw);

  // Victim lies LENGTHWISE along the near half of the station wagon's hood (head near windshield, chest centered right beside Shape!)
  const hoodCenterX = cam.anchorX ?? cam.killerX + fwdX * 0.92;
  const hoodCenterZ = cam.anchorZ ?? cam.killerZ + fwdZ * 0.92;
  const victimLaneX = hoodCenterX - fwdX * 0.2;
  const victimLaneZ = hoodCenterZ - fwdZ * 0.2;
  const victimFootOnHoodX = victimLaneX + carFwdX * 0.95;
  const victimFootOnHoodZ = victimLaneZ + carFwdZ * 0.95;
  const hoodY = cam.anchorY ?? 0.98;

  // Victim starts pinned right in front of Shape beside the front fender (zero clipping through Shape!)
  const preSlamVictimX = victimLaneX - fwdX * 0.48 + carFwdX * 0.15;
  const preSlamVictimZ = victimLaneZ - fwdZ * 0.48 + carFwdZ * 0.15;

  // Shape stands snugly beside the fender directly opposite the victim's chest, offset slightly left (-right * 0.24)
  // so his forward-grip kitchen knife thrusts straight horizontally across into the victim's ribs/chest without clipping the hood!
  const chestOnHoodX = victimLaneX - carFwdX * 0.12;
  const chestOnHoodZ = victimLaneZ - carFwdZ * 0.12;
  const standKillerX = chestOnHoodX - fwdX * 0.82 - rightX * 0.24;
  const standKillerZ = chestOnHoodZ - fwdZ * 0.82 - rightZ * 0.24;

  let victimX: number;
  let victimY: number;
  let victimZ: number;
  let victimYaw = carYaw;
  let victimPitchX: number;
  let victimTorsoX = 0;
  let victimArmLX: number;
  let victimArmRX: number;
  let victimLegLX = 0;
  let victimLegRX = 0;

  let killerX = standKillerX;
  let killerZ = standKillerZ;
  let killerArmLX: number;
  let killerArmRX: number;
  let killerArmRZ: number;
  let killerTorsoX: number;
  let killerTorsoY = 0;
  let killerHeadZ = 0;

  if (p < 0.26) {
    // Phase 1: Grab victim beside the fender & slam them cleanly up onto their back across the hood
    const t = easeOutCubic(p / 0.26);
    victimX = lerp(preSlamVictimX, victimFootOnHoodX, t);
    victimZ = lerp(preSlamVictimZ, victimFootOnHoodZ, t);
    victimYaw = lerpRad(wrapRad(cam.killerYaw + Math.PI), carYaw, t);
    victimY = lerp(0, hoodY + 0.12, t);
    victimPitchX = lerp(0, -(Math.PI / 2 - 0.08), t);
    victimArmLX = lerp(-0.5, -1.2, t);
    victimArmRX = lerp(-0.5, -1.2, t);
    victimLegLX = lerp(0, 0.2, t);
    victimLegRX = lerp(0, 0.14, t);

    killerX = standKillerX - fwdX * lerp(0.32, 0, t);
    killerZ = standKillerZ - fwdZ * lerp(0.32, 0, t);
    killerArmLX = lerp(-0.9, -1.45, t);
    killerArmRX = lerp(-0.45, -0.35, t);
    killerArmRZ = lerp(-0.2, -0.32, t);
    killerTorsoX = lerp(0.08, 0.2, t);
  } else if (p < 0.44) {
    // Phase 2: Pin victim's collar flat on hood with left hand while drawing knife back horizontally (fully visible in frame!)
    const t = smoothstep((p - 0.26) / 0.18);
    victimX = victimFootOnHoodX;
    victimZ = victimFootOnHoodZ;
    victimY = hoodY + 0.12;
    victimPitchX = -(Math.PI / 2 - 0.08);
    victimLegLX = 0.22 + Math.sin(t * 12) * 0.1;
    victimLegRX = 0.14 - Math.sin(t * 12) * 0.1;
    victimArmLX = -1.2;
    victimArmRX = -1.2;

    killerArmLX = -1.48;
    killerArmRX = lerp(-0.35, -0.52, t);
    killerArmRZ = lerp(-0.32, -0.24, t);
    killerTorsoX = lerp(0.2, 0.16, t);
    killerTorsoY = lerp(0, -0.44, t);
  } else if (p < 0.64) {
    // Phase 3: Brutal horizontal-forward chest drive — blade plunges straight into the victim's ribs/chest on the hood!
    const t = easeOutCubic((p - 0.44) / 0.2);
    victimX = victimFootOnHoodX;
    victimZ = victimFootOnHoodZ;
    victimY = hoodY + 0.12;
    victimPitchX = -(Math.PI / 2 - 0.08);
    victimLegLX = 0.24 + Math.sin(t * 16) * 0.12;
    victimLegRX = 0.18 - Math.sin(t * 16) * 0.12;
    victimTorsoX = lerp(0, -0.16, t);
    victimArmLX = lerp(-1.2, -0.75, t);
    victimArmRX = lerp(-1.2, -0.75, t);

    // Zero armRightZ twist keeps forearm cleanly ABOVE the hood; torsoX (+0.34) + armRightX (-0.98) drives blade straight into chest!
    killerArmLX = -1.48;
    killerArmRX = lerp(-0.52, -0.98, t);
    killerArmRZ = lerp(-0.24, 0, t);
    killerTorsoX = lerp(0.16, 0.34, t);
    killerTorsoY = lerp(-0.44, 0.26, t);
  } else if (p < 0.8) {
    // Phase 4: Rip blade cleanly back out & tilt head over the hood
    const t = smoothstep((p - 0.64) / 0.16);
    victimX = victimFootOnHoodX;
    victimZ = victimFootOnHoodZ;
    victimY = hoodY + 0.1;
    victimPitchX = -(Math.PI / 2 - 0.06);
    victimArmLX = -0.35;
    victimArmRX = -0.35;

    killerArmLX = lerp(-1.48, -0.35, t);
    killerArmRX = lerp(-0.98, -0.32, t);
    killerArmRZ = lerp(0, -0.28, t);
    killerTorsoX = lerp(0.34, 0.1, t);
    killerTorsoY = lerp(0.26, -0.18, t);
    killerHeadZ = lerp(0, 0.28, t);
  } else {
    // Phase 5: Victim slumps lifelessly across the hood (zero hood-clipping!) while Shape steps back coldly
    const t = smoothstep((p - 0.8) / 0.2);
    victimX = victimFootOnHoodX + carFwdX * (t * 0.14);
    victimZ = victimFootOnHoodZ + carFwdZ * (t * 0.14);
    victimY = hoodY + 0.08;
    victimPitchX = -(Math.PI / 2 - 0.05);
    victimArmLX = -0.15;
    victimArmRX = -0.15;

    killerX = standKillerX - fwdX * (t * 0.55);
    killerZ = standKillerZ - fwdZ * (t * 0.55);
    killerArmLX = lerp(-0.35, 0, t);
    killerArmRX = lerp(-0.32, -0.26, t);
    killerArmRZ = lerp(-0.28, -0.2, t);
    killerTorsoX = 0.04;
    killerTorsoY = lerp(-0.18, 0, t);
    killerHeadZ = lerp(0.28, 0.14, t);
  }

  // Elevated front-3/4 tracking camera strictly on the OPEN front-headlight side of the car
  const sideBias = lerp(-0.65, 0.35, p);

  return {
    progress: p,
    killer: {
      x: killerX,
      y: 0,
      z: killerZ,
      yaw: cam.killerYaw,
      bodyPitchX: 0,
      torsoX: killerTorsoX,
      torsoY: killerTorsoY,
      headX: 0.22,
      headY: 0,
      headZ: killerHeadZ,
      armLeftX: killerArmLX,
      armLeftZ: 0.12,
      armRightX: killerArmRX,
      armRightY: 0,
      armRightZ: killerArmRZ,
      legLeftX: -0.08,
      legRightX: 0.08,
      slashTrailAlpha: 0,
    },
    victim: {
      x: victimX,
      y: victimY,
      z: victimZ,
      yaw: victimYaw,
      bodyPitchX: victimPitchX,
      torsoX: victimTorsoX,
      torsoY: 0,
      headX: -0.15,
      headY: 0,
      headZ: 0,
      armLeftX: victimArmLX,
      armLeftZ: 0.42,
      armRightX: victimArmRX,
      armRightY: 0,
      armRightZ: -0.42,
      legLeftX: victimLegLX,
      legRightX: victimLegRX,
      slashTrailAlpha: 0,
    },
    camera: {
      originX: chestOnHoodX,
      originZ: chestOnHoodZ,
      desiredX: chestOnHoodX + carFwdX * 3.4 - fwdX * (0.55 + sideBias * 0.25),
      desiredY: lerp(2.15, 1.9, smoothstep(p)),
      desiredZ: chestOnHoodZ + carFwdZ * 3.4 - fwdZ * (0.55 + sideBias * 0.25),
      lookX: chestOnHoodX - fwdX * 0.18,
      lookY: lerp(1.22, 1.06, smoothstep(p)),
      lookZ: chestOnHoodZ - fwdZ * 0.18,
    },
  };
}

function buildWallPinPose(cam: KillCamState, p: number): KillCamFramePose {
  // killerYaw points directly INTO the wall; wall normal points BACK toward killer (-fwd)
  const fwdX = Math.sin(cam.killerYaw);
  const fwdZ = Math.cos(cam.killerYaw);
  const rightX = Math.cos(cam.killerYaw);
  const rightZ = -Math.sin(cam.killerYaw);

  const pinX = cam.anchorX ?? cam.killerX + fwdX * 0.72;
  const pinZ = cam.anchorZ ?? cam.killerZ + fwdZ * 0.72;
  const faceKillerYaw = wrapRad(cam.killerYaw + Math.PI);

  // Offset Shape left (-right * 0.24) so his right knife shoulder sits DEAD CENTER on victim's abdomen/chest
  // with armRightY = 0, armRightZ = 0 — keeping his elbow LOW and forearm + blade thrusting UPWARD into the abdomen!
  const alignedKillerX = pinX - fwdX * 0.66 - rightX * 0.24;
  const alignedKillerZ = pinZ - fwdZ * 0.66 - rightZ * 0.24;

  let victimX = pinX;
  let victimY: number;
  let victimZ = pinZ;
  let victimYaw = faceKillerYaw;
  let victimPitchX = 0;
  let victimTorsoX = 0;
  let victimArmLX: number;
  let victimArmRX: number;
  let victimLegLX = 0;
  let victimLegRX = 0;

  let killerX = alignedKillerX;
  let killerZ = alignedKillerZ;
  let killerArmLX: number;
  let killerArmRX: number;
  let killerArmRZ: number;
  let killerTorsoX = 0.02;
  let killerTorsoY = 0;
  let killerHeadZ = 0;

  if (p < 0.34) {
    // Phase 1: Hoist victim up against wall & thrust kitchen knife cleanly UPWARD into their abdomen/ribs!
    const t = easeOutCubic(p / 0.34);
    victimX = lerp(cam.victimStartX, pinX, t);
    victimZ = lerp(cam.victimStartZ, pinZ, t);
    victimYaw = lerpRad(cam.victimStartYaw, faceKillerYaw, t);
    victimY = lerp(0, 0.56, t);
    victimTorsoX = lerp(0, -0.1, t);
    const kick = Math.sin(p * 30) * 0.25;
    victimLegLX = 0.16 + kick;
    victimLegRX = 0.16 - kick;
    victimArmLX = lerp(-0.3, -1.05, t);
    victimArmRX = lerp(-0.3, -1.05, t);

    // Elbow stays LOW (armRightZ = 0, armRightY = 0); forearm + blade pitch smoothly UPWARD (-0.92 rad) into abdomen!
    killerArmLX = lerp(-0.5, -1.86, t);
    killerArmRX = lerp(-0.28, -0.92, t);
    killerArmRZ = lerp(-0.18, 0, t);
    killerTorsoX = lerp(0.06, -0.04, t);
  } else if (p < 0.68) {
    // Phase 2: Iconic 1978 Myers wall-pin — forearm thrusting UPWARD pinning them aloft while Shape slowly tilts head
    const t = smoothstep((p - 0.34) / 0.34);
    victimY = 0.56;
    victimTorsoX = -0.06;
    const twitch = Math.sin((p - 0.34) * 18) * (1 - t) * 0.16;
    victimLegLX = 0.14 + twitch;
    victimLegRX = 0.1 - twitch;
    victimArmLX = lerp(-1.05, -0.32, t);
    victimArmRX = lerp(-1.05, -0.32, t);

    killerArmLX = -1.86;
    killerArmRX = -0.92;
    killerArmRZ = 0;
    killerTorsoX = -0.04;
    // Slow eerie Myers double-tilt studying the pinned victim
    killerHeadZ =
      t < 0.55
        ? lerp(0, -0.34, smoothstep(t / 0.55))
        : lerp(-0.34, 0.28, smoothstep((t - 0.55) / 0.45));
  } else if (p < 0.8) {
    // Phase 3: Rip the kitchen knife free & begin stepping back to give victim room to collapse
    const t = smoothstep((p - 0.68) / 0.12);
    victimY = 0.52;
    victimArmLX = -0.22;
    victimArmRX = -0.22;

    killerX = alignedKillerX - fwdX * (t * 0.55);
    killerZ = alignedKillerZ - fwdZ * (t * 0.55);
    killerArmLX = lerp(-1.86, -0.85, t);
    killerArmRX = lerp(-0.92, -0.32, easeOutCubic(t));
    killerArmRZ = lerp(0, -0.45, t);
    killerTorsoY = lerp(0, 0.26, t);
    killerHeadZ = 0.24;
  } else {
    // Phase 4: Shape steps clear back & watches victim slide down the wall and slump forward cleanly onto the floor
    const t = smoothstep((p - 0.8) / 0.2);
    victimX = pinX - fwdX * (t * 0.22);
    victimZ = pinZ - fwdZ * (t * 0.22);
    victimY = lerp(0.52, 0.16, easeInQuad(t));
    victimPitchX = lerp(0, Math.PI / 2 - 0.08, t);
    victimArmLX = -0.18;
    victimArmRX = -0.18;

    killerX = alignedKillerX - fwdX * lerp(0.55, 1.45, t);
    killerZ = alignedKillerZ - fwdZ * lerp(0.55, 1.45, t);
    killerArmLX = lerp(-0.85, 0, t);
    killerArmRX = lerp(-0.32, -0.26, t);
    killerArmRZ = lerp(-0.45, -0.2, t);
    killerTorsoY = lerp(0.26, 0, t);
    killerHeadZ = lerp(0.24, 0.1, t);
  }

  // Side-3/4 camera strictly on the clear room/yard side of the wall (-fwd) showing the upward thrust into abdomen!
  const roomOriginX = pinX - fwdX * 0.72;
  const roomOriginZ = pinZ - fwdZ * 0.72;
  const camBack = lerp(1.15, 1.65, smoothstep(p));
  const camSide = lerp(2.35, 1.95, smoothstep(p));

  return {
    progress: p,
    killer: {
      x: killerX,
      y: 0,
      z: killerZ,
      yaw: cam.killerYaw,
      bodyPitchX: 0,
      torsoX: killerTorsoX,
      torsoY: killerTorsoY,
      headX: p > 0.34 && p < 0.72 ? -0.14 : 0.06,
      headY: 0,
      headZ: killerHeadZ,
      armLeftX: killerArmLX,
      armLeftZ: 0.08,
      armRightX: killerArmRX,
      armRightY: 0,
      armRightZ: killerArmRZ,
      legLeftX: -0.06,
      legRightX: 0.06,
      slashTrailAlpha: 0,
    },
    victim: {
      x: victimX,
      y: victimY,
      z: victimZ,
      yaw: victimYaw,
      bodyPitchX: victimPitchX,
      torsoX: victimTorsoX,
      torsoY: 0,
      headX: p > 0.34 ? 0.24 : -0.14,
      headY: 0,
      headZ: 0,
      armLeftX: victimArmLX,
      armLeftZ: 0.48,
      armRightX: victimArmRX,
      armRightY: 0,
      armRightZ: -0.48,
      legLeftX: victimLegLX,
      legRightX: victimLegRX,
      slashTrailAlpha: 0,
    },
    camera: {
      originX: roomOriginX,
      originZ: roomOriginZ,
      desiredX: roomOriginX - fwdX * camBack + rightX * camSide,
      desiredY: lerp(1.42, 1.56, smoothstep(p)),
      desiredZ: roomOriginZ - fwdZ * camBack + rightZ * camSide,
      lookX: pinX - fwdX * 0.24,
      lookY: lerp(1.48, 1.56, Math.sin(p * Math.PI)),
      lookZ: pinZ - fwdZ * 0.24,
    },
  };
}

export function computeKillCamPose(cam: KillCamState): KillCamFramePose {
  const p = getKillCamProgress(cam);
  switch (cam.variant) {
    case "rib-lift":
      return buildRibLiftPose(cam, p);
    case "head-tilt-slash":
      return buildHeadTiltSlashPose(cam, p);
    case "back-lunge":
      return buildBackLungePose(cam, p);
    case "sedan-slam":
      return buildSedanSlamPose(cam, p);
    case "wall-pin":
      return buildWallPinPose(cam, p);
  }
}
