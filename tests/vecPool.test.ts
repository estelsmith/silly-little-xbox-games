import { describe, expect, it } from "vitest";
import { VecPool } from "../src/shared/vecPool.ts";

describe("VecPool", () => {
  it("returns distinct Vectors per draw call within a frame and reuses them after reset", () => {
    const pool = new VecPool(2);
    const a = pool.next(10, 20);
    const b = pool.next(30, 40);
    // Growing past initialSize allocates a new distinct Vector
    const c = pool.next(50, 60);

    expect(a).not.toBe(b);
    expect(b).not.toBe(c);
    expect(a.x).toBe(10);
    expect(a.y).toBe(20);
    expect(b.x).toBe(30);
    expect(b.y).toBe(40);
    expect(c.x).toBe(50);
    expect(c.y).toBe(60);

    pool.reset();
    const a2 = pool.next(100, 200);
    const b2 = pool.next(300, 400);
    expect(a2).toBe(a);
    expect(b2).toBe(b);
    expect(a2.x).toBe(100);
    expect(a2.y).toBe(200);
    expect(b2.x).toBe(300);
    expect(b2.y).toBe(400);
  });

  it("handles zero or negative initial sizes cleanly", () => {
    const pool = new VecPool(-4);
    const first = pool.next(7, 8);
    expect(first.x).toBe(7);
    expect(first.y).toBe(8);
  });
});
