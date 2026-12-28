import { Actor, BoundingBox, CollisionType, vec, type Canvas, type Scene } from "excalibur";
import { detachNonLabelGraphics, optimizeStaticActor } from "../../shared/poolable.ts";
import { createCrispCanvas } from "../../shared/ui.ts";
import { drawRoomCanvas, type RoomRenderDescriptor } from "./art.ts";
import { createBreachCanvas, drawWalkableBreachBackdrop } from "./biomeArt.ts";
import { BREACH_ROOM_HEIGHT, BREACH_ROOM_WIDTH } from "./breach.ts";
import { TILE_SIZE } from "./constants.ts";
import { getHeartDispenserPosition, type GungeonSimulation } from "./simulation.ts";
import type { ChamberFloor, ChamberNumber, Direction } from "./types.ts";

interface MutableDoorDescriptor {
  dir: Direction;
  locked: boolean;
  isBossDoor: boolean;
}

type WorldRenderMode = "none" | "breach" | "room";

/**
 * Renders both the Walkable Twilight Stone Garrison (`sim.phase === "select"`) and active
 * 5-Chamber 2.5D dungeon rooms (including non-rectangular `voidBoxes`, bullet-chipped pillars,
 * Crypt ice patches, Foundry lava pits, Shrines, NPCs, Secret Rooms, teleporter, elevator, and
 * doors) onto a single cached Excalibur actor.
 *
 * Reuses a persistent room `Canvas` across same-sized room transitions and releases the Garrison
 * canvas cleanly when entering Chamber 1 so Xbox WebView2 VRAM stays tight.
 */
export class GungeonWorldRenderer {
  private readonly scene: Scene;
  private readonly roomActor: Actor;
  private readonly doorDescriptors: MutableDoorDescriptor[] = [];
  private currentCanvas: Canvas | null = null;
  private breachCanvas: Canvas | null = null;
  private activeDescriptor: RoomRenderDescriptor | null = null;
  private renderMode: WorldRenderMode = "none";
  private currentWidth = 0;
  private currentHeight = 0;
  private lastFloor: ChamberFloor | null = null;
  private lastChamber: ChamberNumber | 0 = 0;
  private lastRoomId = -1;
  private lastLocked = false;
  private lastCleared = false;
  private lastTeleporterActive = false;
  private lastElevatorOpen = false;
  private lastSecretRevealed = false;
  private lastSecretOpened = false;
  private lastPillarDamageSum = -1;
  private _redrawCount = 0;
  private disposed = false;

  constructor(scene: Scene) {
    this.scene = scene;
    this.roomActor = new Actor({
      name: "ck-world-room",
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

    // Walkable Twilight Stone Garrison hub during character select
    if (sim.phase === "select") {
      this.syncBreach();
      return;
    }

    // Entering dungeon gameplay: release standalone Garrison canvas so VRAM stays tight
    if (this.breachCanvas !== null) {
      this.roomActor.graphics.remove("default");
      this.breachCanvas = null;
      this.currentWidth = 0;
      this.currentHeight = 0;
    }

    const room = sim.getCurrentRoom();
    const chamber = sim.floor.chamber;
    const teleporterActive = room.hasTeleporter && room.visited && room.cleared;
    const secretRevealed = room.secretWall?.revealed ?? false;
    const secretOpened = room.secretWall?.opened ?? false;

    let pillarDamageSum = 0;
    for (let i = 0; i < room.pillarDamage.length; i += 1) {
      pillarDamageSum += room.pillarDamage[i] ?? 0;
    }

    if (
      this.renderMode === "room" &&
      this.currentCanvas !== null &&
      this.lastFloor === sim.floor &&
      this.lastChamber === chamber &&
      this.lastRoomId === room.id &&
      this.lastLocked === room.locked &&
      this.lastCleared === room.cleared &&
      this.lastTeleporterActive === teleporterActive &&
      this.lastElevatorOpen === room.elevatorOpen &&
      this.lastSecretRevealed === secretRevealed &&
      this.lastSecretOpened === secretOpened &&
      this.lastPillarDamageSum === pillarDamageSum
    ) {
      if (!this.roomActor.graphics.isVisible) {
        this.roomActor.graphics.isVisible = true;
      }
      return;
    }

    this.renderMode = "room";
    this.lastFloor = sim.floor;
    this.lastChamber = chamber;
    this.lastRoomId = room.id;
    this.lastLocked = room.locked;
    this.lastCleared = room.cleared;
    this.lastTeleporterActive = teleporterActive;
    this.lastElevatorOpen = room.elevatorOpen;
    this.lastSecretRevealed = secretRevealed;
    this.lastSecretOpened = secretOpened;
    this.lastPillarDamageSum = pillarDamageSum;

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
      shape: room.shape,
      cols: room.cols,
      rows: room.rows,
      tileSize: TILE_SIZE,
      pits: room.pits,
      pillars: room.pillars,
      pillarDamage: room.pillarDamage,
      voidBoxes: room.voidBoxes,
      iceBoxes: room.iceBoxes,
      doors: this.doorDescriptors,
      hasTeleporter: room.hasTeleporter,
      teleporterActive,
      hasElevator: room.kind === "boss" && chamber < 5,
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
      heartDispenserPos: room.hasHeartDispenser ? getHeartDispenserPosition(room) : null,
      shopCounterBox: room.shopCounterBox,
      shrineKind: room.shrines[0]?.kind ?? null,
      npcKind: room.npcs[0]?.kind ?? null,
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
          if (this.renderMode === "breach") {
            drawWalkableBreachBackdrop(ctx, width, height);
            return;
          }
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

  private syncBreach(): void {
    if (
      this.renderMode === "breach" &&
      (this.breachCanvas !== null || this.currentCanvas !== null)
    ) {
      if (!this.roomActor.graphics.isVisible) {
        this.roomActor.graphics.isVisible = true;
      }
      return;
    }

    this.renderMode = "breach";
    this.lastRoomId = -1;
    this.lastPillarDamageSum = -1;

    // Reuse an existing 960x560 persistent canvas if returning from a standard chamber room
    if (
      this.currentCanvas !== null &&
      this.currentWidth === BREACH_ROOM_WIDTH &&
      this.currentHeight === BREACH_ROOM_HEIGHT
    ) {
      this.currentCanvas.flagDirty();
      this.roomActor.graphics.localBounds = BoundingBox.fromDimension(
        BREACH_ROOM_WIDTH,
        BREACH_ROOM_HEIGHT,
        vec(0, 0),
      );
      this._redrawCount += 1;
      this.roomActor.graphics.isVisible = true;
      return;
    }

    // Release any differently sized room canvas (e.g., Boss room) and bake Garrison cleanly
    if (this.currentCanvas !== null) {
      this.roomActor.graphics.remove("default");
      this.currentCanvas = null;
    }

    const canvas = createBreachCanvas(BREACH_ROOM_WIDTH, BREACH_ROOM_HEIGHT);
    this.breachCanvas = canvas;
    this.currentWidth = BREACH_ROOM_WIDTH;
    this.currentHeight = BREACH_ROOM_HEIGHT;
    this.roomActor.graphics.use(canvas);
    this.roomActor.graphics.anchor = vec(0, 0);
    this.roomActor.graphics.localBounds = BoundingBox.fromDimension(
      BREACH_ROOM_WIDTH,
      BREACH_ROOM_HEIGHT,
      vec(0, 0),
    );
    this._redrawCount += 1;
    this.roomActor.graphics.isVisible = true;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.currentCanvas = null;
    this.breachCanvas = null;
    this.activeDescriptor = null;
    this.doorDescriptors.length = 0;
    this.renderMode = "none";
    this.currentWidth = 0;
    this.currentHeight = 0;
    this.lastFloor = null;
    this.lastChamber = 0;
    this.lastRoomId = -1;
    this.lastLocked = false;
    this.lastCleared = false;
    this.lastTeleporterActive = false;
    this.lastElevatorOpen = false;
    this.lastSecretRevealed = false;
    this.lastSecretOpened = false;
    this.lastPillarDamageSum = -1;
    detachNonLabelGraphics([this.roomActor]);
    if (!this.roomActor.isKilled) {
      this.scene.remove(this.roomActor);
    }
  }
}
