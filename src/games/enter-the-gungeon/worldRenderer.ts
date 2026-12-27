import { Actor, BoundingBox, CollisionType, vec, type Canvas, type Scene } from "excalibur";
import { detachNonLabelGraphics, optimizeStaticActor } from "../../shared/poolable.ts";
import { createCrispCanvas } from "../../shared/ui.ts";
import { drawRoomCanvas, type RoomRenderDescriptor } from "./art.ts";
import { TILE_SIZE } from "./constants.ts";
import type { GungeonSimulation } from "./simulation.ts";
import type { ChamberFloor, Direction } from "./types.ts";

interface MutableDoorDescriptor {
  dir: Direction;
  locked: boolean;
  isBossDoor: boolean;
}

/**
 * Renders the active Chamber room floor, 2.5D stone walls, pits, pillars, banners,
 * teleporter pad, elevator, secret walls, and doorways onto a single cached Excalibur
 * actor. Reuses a persistent room `Canvas` across same-sized room transitions and
 * architectural state updates, only reallocating when pixel dimensions change.
 */
export class GungeonWorldRenderer {
  private readonly scene: Scene;
  private readonly roomActor: Actor;
  private readonly doorDescriptors: MutableDoorDescriptor[] = [];
  private currentCanvas: Canvas | null = null;
  private activeDescriptor: RoomRenderDescriptor | null = null;
  private currentWidth = 0;
  private currentHeight = 0;
  private lastFloor: ChamberFloor | null = null;
  private lastRoomId = -1;
  private lastLocked = false;
  private lastCleared = false;
  private lastTeleporterActive = false;
  private lastElevatorOpen = false;
  private lastSecretRevealed = false;
  private lastSecretOpened = false;
  private _redrawCount = 0;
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
    this.roomActor.graphics.isVisible = false;
    this.scene.add(this.roomActor);
  }

  get redrawCount(): number {
    return this._redrawCount;
  }

  setVisible(visible: boolean): void {
    if (this.disposed) {
      return;
    }
    if (this.roomActor.graphics.isVisible !== visible) {
      this.roomActor.graphics.isVisible = visible;
    }
  }

  sync(sim: GungeonSimulation): void {
    if (this.disposed) {
      return;
    }
    if (sim.phase === "select") {
      this.setVisible(false);
      return;
    }

    const room = sim.getCurrentRoom();
    const chamber = sim.floor.chamber;
    const teleporterActive = room.hasTeleporter && room.visited && room.cleared;
    const secretRevealed = room.secretWall?.revealed ?? false;
    const secretOpened = room.secretWall?.opened ?? false;

    if (
      this.currentCanvas !== null &&
      this.lastFloor === sim.floor &&
      this.lastRoomId === room.id &&
      this.lastLocked === room.locked &&
      this.lastCleared === room.cleared &&
      this.lastTeleporterActive === teleporterActive &&
      this.lastElevatorOpen === room.elevatorOpen &&
      this.lastSecretRevealed === secretRevealed &&
      this.lastSecretOpened === secretOpened
    ) {
      if (!this.roomActor.graphics.isVisible) {
        this.roomActor.graphics.isVisible = true;
      }
      return;
    }

    this.lastFloor = sim.floor;
    this.lastRoomId = room.id;
    this.lastLocked = room.locked;
    this.lastCleared = room.cleared;
    this.lastTeleporterActive = teleporterActive;
    this.lastElevatorOpen = room.elevatorOpen;
    this.lastSecretRevealed = secretRevealed;
    this.lastSecretOpened = secretOpened;

    const doorCount = room.doors.length;
    this.doorDescriptors.length = doorCount;
    for (let i = 0; i < doorCount; i += 1) {
      const door = room.doors[i];
      if (!door) {
        continue;
      }
      const existing = this.doorDescriptors[i];
      if (existing) {
        existing.dir = door.dir;
        existing.locked = room.locked;
        existing.isBossDoor = door.isBossDoor;
      } else {
        this.doorDescriptors[i] = {
          dir: door.dir,
          locked: room.locked,
          isBossDoor: door.isBossDoor,
        };
      }
    }

    this.activeDescriptor = {
      chamber,
      kind: room.kind,
      cols: room.cols,
      rows: room.rows,
      tileSize: TILE_SIZE,
      pits: room.pits,
      pillars: room.pillars,
      doors: this.doorDescriptors,
      hasTeleporter: room.hasTeleporter,
      teleporterActive,
      hasElevator: room.kind === "boss",
      elevatorOpen: room.elevatorOpen,
      seed: room.seed,
      secretWall: room.secretWall
        ? {
            dir: room.secretWall.dir,
            revealed: room.secretWall.revealed,
            opened: room.secretWall.opened,
          }
        : null,
      hasHeartDispenser: room.hasHeartDispenser,
      shopCounterBox: room.shopCounterBox,
    };

    const width = room.cols * TILE_SIZE;
    const height = room.rows * TILE_SIZE;
    if (
      this.currentCanvas === null ||
      this.currentWidth !== width ||
      this.currentHeight !== height
    ) {
      if (this.currentCanvas !== null) {
        this.roomActor.graphics.remove("default");
        this.currentCanvas = null;
      }
      this.currentWidth = width;
      this.currentHeight = height;
      const nextCanvas = createCrispCanvas({
        width,
        height,
        quality: 1.5,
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
    this._redrawCount += 1;
    this.roomActor.graphics.isVisible = true;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.currentCanvas = null;
    this.activeDescriptor = null;
    this.doorDescriptors.length = 0;
    this.currentWidth = 0;
    this.currentHeight = 0;
    this.lastFloor = null;
    this.lastRoomId = -1;
    this.lastLocked = false;
    this.lastCleared = false;
    this.lastTeleporterActive = false;
    this.lastElevatorOpen = false;
    this.lastSecretRevealed = false;
    this.lastSecretOpened = false;
    detachNonLabelGraphics([this.roomActor]);
    if (!this.roomActor.isKilled) {
      this.scene.remove(this.roomActor);
    }
  }
}
