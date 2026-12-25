/** Where rafts sit in the world, and helpers that turn raft cells into world points. */
import { PARTS } from "../config.ts";
import { CELL, RAFT_BASE_Y, VIEW_W } from "../contracts.ts";
import type { GameState, PlacedPart, Point, RaftFrame, Walker } from "../contracts.ts";
import { walkerLocal } from "./nav.ts";
import { raftToWorld } from "./raft.ts";

/** World y where floating things sit. */
export const WATERLINE_Y = RAFT_BASE_Y - 20;

function setFrame(out: RaftFrame, x: number, y: number, scale: number): RaftFrame {
  out.x = x;
  out.y = y;
  out.scale = scale;
  out.tiltRad = 0;
  return out;
}

export function duelRaftFrame(out: RaftFrame): RaftFrame {
  return setFrame(out, 300, RAFT_BASE_Y, 0.75);
}

/** Dig frames are in dig-world coordinates: the raft is moored left of x 200. */
export function raftFrameFor(state: GameState, out: RaftFrame): RaftFrame {
  switch (state.phase) {
    case "fight":
    case "finale":
      return duelRaftFrame(out);
    case "dig":
      return setFrame(out, 90, 620, 0.35);
    case "brawl":
      return setFrame(out, 100, RAFT_BASE_Y, 0.4);
    default:
      return setFrame(out, VIEW_W / 2, RAFT_BASE_Y, 1);
  }
}

const frame: RaftFrame = { x: 0, y: 0, scale: 1, tiltRad: 0 };

/** World position of an actor's feet. */
export function walkerWorld(state: GameState, walker: Walker, out: Point): Point {
  walkerLocal(walker, out);
  return raftToWorld(raftFrameFor(state, frame), out.x, out.y, out);
}

/** World position of the middle of a part. */
export function partWorld(state: GameState, part: PlacedPart, out: Point): Point {
  const spec = PARTS[part.kind];
  return raftToWorld(
    raftFrameFor(state, frame),
    (part.col + spec.w / 2) * CELL,
    -(part.row + spec.h / 2) * CELL,
    out,
  );
}
