import { Actor, BoundingBox, CollisionType, vec, type Canvas, type Scene } from "excalibur";
import { detachNonLabelGraphics, optimizeStaticActor } from "../../shared/poolable.ts";
import { createCrispCanvas } from "../../shared/ui.ts";
import { drawRoomCanvas, type RoomRenderDescriptor } from "./art.ts";
import { TILE_SIZE } from "./constants.ts";
import type { GungeonSimulation } from "./simulation.ts";

/**
 * Renders the active Chamber room floor, 3/4 stone walls, pits, pillars, torches,
 * teleporter pad, elevator, and doorways onto a single cached Excalibur actor.
 * Reuses a persistent room `Canvas` across room transitions and state updates
 * whenever room dimensions match, only reallocating if pixel dimensions change.
 */
export class GungeonWorldRenderer {
  private readonly scene: Scene;
  private readonly roomActor: Actor;
  private currentCanvas: Canvas | null = null;
  private activeDescriptor: RoomRenderDescriptor | null = null;
  private currentWidth = 0;
  private currentHeight = 0;
  private lastRevision = -1;
  private lastChamber = -1;
  private lastRoomId = -1;
  private lastLocked = false;
  private lastCleared = false;
  private lastElevatorOpen = false;
  private disposed = false;

  constructor(scene: Scene) {
    this.scene = scene;
    this.roomActor = new Actor({
      name: "gungeon-world-room",
      pos: vec(0, 0),
      anchor: vec(0, 0),
      z: 0,
      collisionType: CollisionType.PreventCollision,
    });
    optimizeStaticActor(this.roomActor, { forceOnScreen: true });
    this.scene.add(this.roomActor);
  }

  sync(sim: GungeonSimulation): void {
    if (this.disposed) {
      return;
    }
    const room = sim.getCurrentRoom();
    const chamber = sim.floor.chamber;
    if (
      this.currentCanvas !== null &&
      this.lastRevision === sim.roomRevision &&
      this.lastChamber === chamber &&
      this.lastRoomId === room.id &&
      this.lastLocked === room.locked &&
      this.lastCleared === room.cleared &&
      this.lastElevatorOpen === room.elevatorOpen
    ) {
      return;
    }

    this.lastRevision = sim.roomRevision;
    this.lastChamber = chamber;
    this.lastRoomId = room.id;
    this.lastLocked = room.locked;
    this.lastCleared = room.cleared;
    this.lastElevatorOpen = room.elevatorOpen;

    this.activeDescriptor = {
      chamber,
      kind: room.kind,
      cols: room.cols,
      rows: room.rows,
      tileSize: TILE_SIZE,
      pits: room.pits,
      pillars: room.pillars,
      doors: room.doors.map((door) => ({
        dir: door.dir,
        locked: room.locked,
        isBossDoor: door.isBossDoor,
      })),
      hasTeleporter: room.hasTeleporter,
      teleporterActive: room.hasTeleporter && room.visited && room.cleared,
      hasElevator: room.kind === "boss",
      elevatorOpen: room.elevatorOpen,
      seed: room.seed,
    };

    const width = room.cols * TILE_SIZE;
    const height = room.rows * TILE_SIZE;
    if (
      this.currentCanvas === null ||
      this.currentWidth !== width ||
      this.currentHeight !== height
    ) {
      this.currentWidth = width;
      this.currentHeight = height;
      const nextCanvas = createCrispCanvas({
        width,
        height,
        cache: true,
        draw: (ctx: CanvasRenderingContext2D) => {
          if (this.activeDescriptor) {
            drawRoomCanvas(ctx, this.activeDescriptor);
          }
        },
      });
      this.currentCanvas = nextCanvas;
      this.roomActor.graphics.use(nextCanvas);
      this.roomActor.graphics.anchor = vec(0, 0);
      this.roomActor.graphics.localBounds = BoundingBox.fromDimension(
        room.width,
        room.height,
        vec(0, 0),
      );
    } else {
      this.currentCanvas.flagDirty();
    }
    this.roomActor.graphics.isVisible = true;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.currentCanvas = null;
    this.activeDescriptor = null;
    this.currentWidth = 0;
    this.currentHeight = 0;
    this.lastRevision = -1;
    this.lastChamber = -1;
    this.lastRoomId = -1;
    detachNonLabelGraphics([this.roomActor]);
    if (!this.roomActor.isKilled) {
      this.scene.remove(this.roomActor);
    }
  }
}
