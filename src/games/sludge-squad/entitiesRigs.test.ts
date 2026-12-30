import { Animation } from "@babylonjs/core/Animations/animation";
import { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { describe, expect, it } from "vitest";
import {
  clipDurationSec,
  JointRestPose,
  ShotOriginCache,
  smoothGroundSpeed,
  walkPlaybackRatio,
} from "./entitiesRigs.ts";

describe("walk playback", () => {
  it("plays the clip in proportion to ground speed and body scale", () => {
    expect(walkPlaybackRatio(1.4, 1.4, 1, 9)).toBeCloseTo(1);
    expect(walkPlaybackRatio(2.8, 1.4, 1, 9)).toBeCloseTo(2);
    expect(walkPlaybackRatio(2.8, 1.4, 2, 9)).toBeCloseTo(1);
  });

  it("keeps the old rate for models without a measured stride", () => {
    expect(walkPlaybackRatio(3, undefined, 1, 1.35)).toBe(1.35);
  });

  it("smooths measured speed and ignores teleports", () => {
    let speed = 0;
    for (let i = 0; i < 120; i += 1) {
      speed = smoothGroundSpeed(speed, 2 / 60, 1 / 60);
    }
    expect(speed).toBeCloseTo(2, 2);
    expect(smoothGroundSpeed(speed, 40, 1 / 60)).toBe(speed);
    expect(smoothGroundSpeed(speed, 1, 0)).toBe(speed);
  });
});

describe("shot origins", () => {
  it("keeps the point a shot left from until its slot is reused", () => {
    const cache = new ShotOriginCache(2);
    cache.remember(7, 1, 2, 3);
    cache.remember(8, 4, 5, 6);
    const slot = cache.find(7);
    expect([cache.axis(slot, 0), cache.axis(slot, 1), cache.axis(slot, 2)]).toEqual([1, 2, 3]);
    cache.remember(9, 0, 0, 0);
    expect(cache.find(7)).toBe(-1);
    expect(cache.find(8)).toBeGreaterThanOrEqual(0);
    cache.clear();
    expect(cache.find(8)).toBe(-1);
  });
});

describe("rig helpers", () => {
  it("measures clips and puts a rig back into its rest pose", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const joint = new TransformNode("Hips", scene);
    joint.position.set(0, 0.9, 0);
    joint.rotationQuaternion = Quaternion.Identity();
    const anim = new Animation("fall", "position", 30, Animation.ANIMATIONTYPE_VECTOR3);
    anim.setKeys([
      { frame: 0, value: new Vector3(0, 0.9, 0) },
      { frame: 45, value: new Vector3(0, 0.1, 0) },
    ]);
    const clip = new AnimationGroup("Death", scene);
    clip.addTargetedAnimation(anim, joint);
    expect(clipDurationSec(clip)).toBeCloseTo(1.5);

    const rest = new JointRestPose([clip]);
    joint.position.set(0, 0.1, 0.4);
    joint.rotationQuaternion.set(1, 0, 0, 0);
    rest.restore();
    expect(joint.position.asArray()[1]).toBeCloseTo(0.9);
    expect(joint.rotationQuaternion.asArray()).toEqual([0, 0, 0, 1]);
    scene.dispose();
    engine.dispose();
  });
});
