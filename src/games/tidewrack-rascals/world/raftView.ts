import { Actor, CollisionType, type Scene, vec } from "excalibur";
import { optimizeStaticActor } from "../../../shared/poolable.ts";
import { gunRig, partArtId } from "../art/artMap.ts";
import { useArt } from "../art/artRegistry.ts";
import { PART_ORDER, PARTS } from "../config.ts";
import type { GameState, PartClass, PlacedPart, Point, RaftFrame } from "../contracts.ts";
import { CELL, GRID_COLS } from "../contracts.ts";
import { raftFrameFor } from "../simulation/frames.ts";
import { raftToWorld } from "../simulation/raft.ts";
import { gunReloadSec } from "../simulation/shots.ts";
import { createSprite, pose, setVisible, setZ, SpritePool } from "./entityPools.ts";
import { BRAWL_SWELL } from "./seaView.ts";
import type { ViewClock } from "./viewClock.ts";

const PART_SLOTS = 60;
const JAM_SLOTS = 6;
const DEG = Math.PI / 180;
/** Raft-local x of the root actor. */
export const RAFT_MID = (GRID_COLS * CELL) / 2;
const BOB_PX = 3;
const TILT_RAD = 1.2 * DEG;
/** How much deeper a full raft sits. */
const SINK_PX = 9;
const RECOIL_SEC = 0.25;

const CLASS_Z: Readonly<Record<PartClass, number>> = { float: 13, room: 14, deck: 15, fixture: 16 };

interface SeenPart {
  id: number;
  x: number;
  y: number;
}

/** Our raft: one root actor that bobs, with every part (and later every animal) hung on it. */
export class RaftView {
  readonly root: Actor;
  /** Where the raft is drawn, bobbing included. The simulation keeps to the level frame. */
  readonly frame: RaftFrame = { x: 0, y: 0, scale: 1, tiltRad: 0 };
  private readonly parts: SpritePool;
  private readonly jams: SpritePool;
  private readonly barrel: Actor;
  /** Middles of the parts drawn last, so a part's splinters appear even after it has gone. */
  private readonly seen: SeenPart[] = Array.from({ length: PART_SLOTS }, () => ({
    id: -1,
    x: 0,
    y: 0,
  }));
  private swell = 1;

  constructor(scene: Scene) {
    this.root = new Actor({
      name: "tidewrack-raft",
      pos: vec(0, 0),
      z: 0,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.root);
    scene.add(this.root);
    this.parts = new SpritePool(this.root, "part", PART_SLOTS, CLASS_Z.float);
    this.jams = new SpritePool(this.root, "jam", JAM_SLOTS, 16.6);
    this.barrel = createSprite(this.root, "barrel", 16.5);
  }

  get active(): number {
    return this.parts.active;
  }

  sync(state: GameState, clock: ViewClock, scrollX: number): void {
    this.placeRoot(state, clock, scrollX);
    const aimed = state.phase === "fight" || state.phase === "finale";
    const stationId = aimed ? state.captain.stationPartId : -1;
    let barrelShown = false;
    this.parts.begin();
    this.jams.begin();
    state.run.raft.parts.forEach((part, index) => {
      const actor = this.parts.next();
      if (!actor) {
        return;
      }
      const { w, h, hp, partClass } = PARTS[part.kind];
      const rig = part.id === stationId ? gunRig(part) : null;
      const look = part.holed || part.wrecked ? 2 : part.hp < hp * 0.6 ? 1 : 0;
      if (this.parts.isStale(PART_ORDER.indexOf(part.kind) * 4 + (rig ? 3 : look))) {
        useArt(actor, rig ? rig.baseId : partArtId(part, hp));
      }
      const x = part.col * CELL - RAFT_MID;
      const y = -part.row * CELL;
      setZ(actor, CLASS_Z[partClass]);
      pose(actor, x, y);
      if (rig) {
        barrelShown = true;
        this.placeBarrel(part, rig.barrelId, x + rig.pivotX, y + rig.pivotY, state.captain.aimDeg);
      }
      const middleX = x + (w * CELL) / 2;
      const middleY = y - (h * CELL) / 2;
      if (part.jamSec > 0) {
        this.placeJam(middleX, middleY, index, clock);
      }
      const seen = this.seen[index];
      if (seen) {
        seen.id = part.id;
        seen.x = middleX + RAFT_MID;
        seen.y = middleY;
      }
    });
    this.parts.end();
    this.jams.end();
    setVisible(this.barrel, barrelShown);
  }

  /** World position of a part's middle, even if it broke since the last frame. */
  partCentre(partId: number, out: Point): boolean {
    for (const seen of this.seen) {
      if (seen.id === partId) {
        raftToWorld(this.frame, seen.x, seen.y, out);
        return true;
      }
    }
    return false;
  }

  /** Raft-local to world, through the frame as drawn. */
  toWorld(localX: number, localY: number, out: Point): Point {
    return raftToWorld(this.frame, localX, localY, out);
  }

  private placeRoot(state: GameState, clock: ViewClock, scrollX: number): void {
    const { frame } = this;
    raftFrameFor(state, frame);
    frame.x -= scrollX;
    // The building grid lies on the level raft, so it holds its breath for a moment.
    this.swell = clock.ease(this.swell, state.overlay === "build" || state.dig ? 0 : 1, 9);
    frame.y +=
      (Math.sin(clock.sec * 1.3) * BOB_PX + (state.run.water / 100) * SINK_PX) * this.swell;
    frame.tiltRad = Math.sin(clock.sec * 0.9 + 0.6) * TILT_RAD * this.swell * 0.8;
    if (state.brawl) {
      // Moored alongside, it rides up on the same swell and keeps its barrels in view.
      frame.y -= BRAWL_SWELL;
    }
    if (state.result) {
      // Beside the newspaper: riding high after a win, on the way down after a loss.
      const lost = state.result.outcome === "lost";
      frame.x = 1128;
      frame.scale = 0.42;
      frame.y += lost ? 58 : 0;
      frame.tiltRad += lost ? 0.17 : 0;
    }
    this.root.pos.setTo(frame.x, frame.y);
    if (this.root.scale.x !== frame.scale) {
      this.root.scale.setTo(frame.scale, frame.scale);
    }
    this.root.rotation = frame.tiltRad;
  }

  private placeBarrel(
    part: PlacedPart,
    art: Parameters<typeof useArt>[1],
    x: number,
    y: number,
    aimDeg: number,
  ): void {
    useArt(this.barrel, art);
    const sinceShot = gunReloadSec(part.kind) - part.reloadSec;
    const kick = part.reloadSec > 0 ? Math.max(0, 1 - sinceShot / RECOIL_SEC) * 9 : 0;
    const angle = -aimDeg * DEG;
    pose(this.barrel, x - Math.cos(angle) * kick, y - Math.sin(angle) * kick, 1, angle);
  }

  private placeJam(x: number, y: number, index: number, clock: ViewClock): void {
    const actor = this.jams.next();
    if (actor) {
      useArt(actor, "prop/paperwork");
      pose(actor, x + 4, y + 2, 1.15, Math.sin(clock.sec * 9 + index) * 0.12);
    }
  }
}
