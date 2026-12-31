import { describe, expect, it } from "vitest";
import { CameraShake } from "../src/shared/cameraShake.ts";

describe("CameraShake", () => {
  it("holds full strength, then fades out and stops", () => {
    const shake = new CameraShake();
    shake.add(0.5, 1);
    expect(shake.advance(0.25, 4)).toBe(0.5);
    expect(shake.advance(0.625, 4)).toBe(0.25);
    expect(shake.remainingSec).toBe(0.125);
    expect(shake.advance(5, 4)).toBe(0);
    expect(shake.remainingSec).toBe(0);
  });

  it("keeps the stronger and the longer of two overlapping jolts", () => {
    const shake = new CameraShake();
    shake.add(0.5, 0.2);
    shake.add(0.1, 2);
    expect(shake.remainingSec).toBe(2);
    expect(shake.advance(0, 4)).toBe(0.5);
  });

  it("forgets an old jolt's strength once it is over or reset", () => {
    const shake = new CameraShake();
    shake.add(0.5, 0.1);
    shake.advance(1, 4);
    shake.add(0.1, 1);
    expect(shake.advance(0, 4)).toBe(0.1);
    shake.reset();
    expect(shake.remainingSec).toBe(0);
    expect(shake.advance(0, 4)).toBe(0);
  });
});
