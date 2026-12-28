import { BREACH_UNLOCK_CATALOG } from "./catalog.ts";
import { PLAYER_RADIUS } from "./constants.ts";
import type { GunId, GungeoneerId, GungeonRecords, RectBox, WalkableBreachState } from "./types.ts";

export const BREACH_ROOM_WIDTH = 960;
export const BREACH_ROOM_HEIGHT = 560;

export interface BreachSpot {
  readonly id: GungeoneerId;
  readonly x: number;
  readonly y: number;
}

export const BREACH_CHAR_SPOTS: readonly BreachSpot[] = [
  { id: "marine", x: 240, y: 235 },
  { id: "hunter", x: 310, y: 395 },
  { id: "convict", x: 650, y: 395 },
  { id: "pilot", x: 720, y: 235 },
];

export const BREACH_UNLOCK_STAND_POS: { readonly x: number; readonly y: number } = {
  x: 185,
  y: 145,
};

export const BREACH_KEEP_DOOR_POS: { readonly x: number; readonly y: number } = {
  x: BREACH_ROOM_WIDTH * 0.5,
  y: 100,
};

const BREACH_CENTER_TABLE_BOX: RectBox = {
  x: BREACH_ROOM_WIDTH * 0.5 - 48,
  y: 256,
  w: 96,
  h: 68,
};

const BREACH_MIN_X = 72;
const BREACH_MAX_X = BREACH_ROOM_WIDTH - 72;
const BREACH_MIN_Y = 92;
const BREACH_MAX_Y = BREACH_ROOM_HEIGHT - 64;
const BREACH_MOVE_SPEED = 215;
const BREACH_CHAR_INTERACT_RADIUS = 72;
const BREACH_STAND_INTERACT_RADIUS = 80;
const BREACH_DOOR_PROMPT_RADIUS = 84;
const BREACH_DOOR_ENTER_Y = 104;
const BREACH_DOOR_ENTER_HALF_W = 46;

function resolveCircleVsBox(pos: { x: number; y: number }, radius: number, box: RectBox): void {
  const closestX = Math.max(box.x, Math.min(pos.x, box.x + box.w));
  const closestY = Math.max(box.y, Math.min(pos.y, box.y + box.h));
  const dx = pos.x - closestX;
  const dy = pos.y - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= radius * radius) {
    return;
  }
  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    pos.x += (dx / dist) * push;
    pos.y += (dy / dist) * push;
    return;
  }
  // Center is inside box: push out along nearest edge
  const leftPen = pos.x - box.x;
  const rightPen = box.x + box.w - pos.x;
  const topPen = pos.y - box.y;
  const bottomPen = box.y + box.h - pos.y;
  const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
  if (minPen === leftPen) {
    pos.x = box.x - radius;
  } else if (minPen === rightPen) {
    pos.x = box.x + box.w + radius;
  } else if (minPen === topPen) {
    pos.y = box.y - radius;
  } else {
    pos.y = box.y + box.h + radius;
  }
}

export function createWalkableBreachState(selected: GungeoneerId): WalkableBreachState {
  const spot = BREACH_CHAR_SPOTS.find((s) => s.id === selected);
  // Spawn on the Garrison courtyard carpet clear of the central blue-orb table and north stairwell
  return {
    x: BREACH_ROOM_WIDTH * 0.5,
    y: 392,
    facingX: spot && spot.x < BREACH_ROOM_WIDTH * 0.5 ? -1 : 1,
    animTime: 0,
    nearbyGungeoneer: null,
    nearbyUnlockStand: false,
    nearKeepDoor: false,
    unlockNotice: "",
    unlockNoticeTimerSec: 0,
  };
}

export function stepWalkableBreach(
  state: WalkableBreachState,
  dtSec: number,
  moveX: number,
  moveY: number,
  records: GungeonRecords,
): { selected: GungeoneerId | null; enterKeep: boolean; unlockStandNearby: boolean } {
  const safeDt = Math.max(0, Math.min(dtSec, 0.1));

  if (state.unlockNoticeTimerSec > 0) {
    state.unlockNoticeTimerSec = Math.max(0, state.unlockNoticeTimerSec - safeDt);
    if (state.unlockNoticeTimerSec === 0) {
      state.unlockNotice = "";
    }
  }

  const inputLen = Math.hypot(moveX, moveY);
  if (inputLen > 0.01) {
    const scale = inputLen > 1 ? 1 / inputLen : 1;
    const nx = moveX * scale;
    const ny = moveY * scale;
    state.x += nx * BREACH_MOVE_SPEED * safeDt;
    state.y += ny * BREACH_MOVE_SPEED * safeDt;
    if (Math.abs(nx) > 0.08) {
      state.facingX = nx >= 0 ? 1 : -1;
    }
    state.animTime += safeDt;
  } else {
    state.animTime += safeDt * 0.35;
  }

  resolveCircleVsBox(state, PLAYER_RADIUS, BREACH_CENTER_TABLE_BOX);

  state.x = Math.max(BREACH_MIN_X, Math.min(BREACH_MAX_X, state.x));
  state.y = Math.max(BREACH_MIN_Y, Math.min(BREACH_MAX_Y, state.y));

  // Detect closest lounging Raider station
  let closestChar: GungeoneerId | null = null;
  let closestDist = BREACH_CHAR_INTERACT_RADIUS;
  for (const spot of BREACH_CHAR_SPOTS) {
    const d = Math.hypot(state.x - spot.x, state.y - spot.y);
    if (d <= closestDist) {
      closestDist = d;
      closestChar = spot.id;
    }
  }
  state.nearbyGungeoneer = closestChar;

  // Detect Bolt & Sprocket Keep Credit Unlock Stand
  const hasRemainingUnlocks = BREACH_UNLOCK_CATALOG.some(
    (entry) => !records.unlockedGuns.includes(entry.gunId),
  );
  const standDist = Math.hypot(
    state.x - BREACH_UNLOCK_STAND_POS.x,
    state.y - BREACH_UNLOCK_STAND_POS.y,
  );
  const unlockStandNearby = hasRemainingUnlocks && standDist <= BREACH_STAND_INTERACT_RADIUS;
  state.nearbyUnlockStand = unlockStandNearby;

  // Detect North Keep Archway prompt & direct stairwell entry
  const doorDist = Math.hypot(state.x - BREACH_KEEP_DOOR_POS.x, state.y - BREACH_KEEP_DOOR_POS.y);
  state.nearKeepDoor = doorDist <= BREACH_DOOR_PROMPT_RADIUS;
  const enterKeep =
    state.y <= BREACH_DOOR_ENTER_Y &&
    Math.abs(state.x - BREACH_KEEP_DOOR_POS.x) <= BREACH_DOOR_ENTER_HALF_W;

  return {
    selected: closestChar,
    enterKeep,
    unlockStandNearby,
  };
}

export function tryBuyBreachUnlock(records: GungeonRecords): {
  unlockedGun: GunId | null;
  cost: number;
  nextRecords: GungeonRecords;
} {
  const unlockedSet = new Set<GunId>(records.unlockedGuns);
  const nextEntry = BREACH_UNLOCK_CATALOG.find((entry) => !unlockedSet.has(entry.gunId));
  if (!nextEntry) {
    return {
      unlockedGun: null,
      cost: 0,
      nextRecords: records,
    };
  }
  if (records.hegemonyCredits < nextEntry.cost) {
    return {
      unlockedGun: null,
      cost: nextEntry.cost,
      nextRecords: records,
    };
  }

  const nextRecords: GungeonRecords = {
    ...records,
    hegemonyCredits: records.hegemonyCredits - nextEntry.cost,
    unlockedGuns: [...records.unlockedGuns, nextEntry.gunId],
  };

  return {
    unlockedGun: nextEntry.gunId,
    cost: nextEntry.cost,
    nextRecords,
  };
}
