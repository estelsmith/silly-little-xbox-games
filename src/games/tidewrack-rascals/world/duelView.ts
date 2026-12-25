import type { Actor, Scene } from "excalibur";
import { duelTargetArtId, gunRig, shotArtId } from "../art/artMap.ts";
import { useArt } from "../art/artRegistry.ts";
import { MARKER_LEAD_SEC, SHOT_SLOTS } from "../config.ts";
import type { DuelState, DuelTarget, GameState, Point, Shot, ShotKind } from "../contracts.ts";
import { WATERLINE_Y } from "../simulation/frames.ts";
import { findPart } from "../simulation/raft.ts";
import { duelMuzzle } from "../simulation/shots.ts";
import { AimArc } from "./aimArc.ts";
import { nextRival } from "./animalSprite.ts";
import { createSprite, pose, setVisible, SpritePool } from "./entityPools.ts";
import type { MeterBatch } from "./meterBatch.ts";
import type { ViewClock } from "./viewClock.ts";

const TARGET_SLOTS = 4;
const LOOKOUT_SLOTS = 3;
const HULL_DECK_Y = 67;
const MILL_X = 960;
const MILL_Y = 400;
/** The mill drops onto its broken stilts after the first stage. */
const MILL_SLUMP = 64;
const STILT_XS: readonly number[] = [860, 960, 1060];
/** Broken stilts wedge up under the sagging deck and reach down past the front wave. */
const STUMP_Y = 450;
const STUMP_SCALE = 1.25;
/** Whole ones are drawn a little long, so their feet are always wet. */
const STILT_SCALE = 1.08;
const STILT_SINK = 4;
const HESTER_X = 1010;
const HESTER_ABOVE_MILL = 206;
const HIT_SEC = 0.35;
const BOIL_SEC = 0.6;

const SHOT_SCALE: Readonly<Record<ShotKind, number>> = {
  fruit: 0.95,
  bigFruit: 0.95,
  paperwork: 1,
  barrel: 0.95,
};
const SHOT_STAMP: Readonly<Record<ShotKind, number>> = {
  fruit: 0,
  bigFruit: 1,
  paperwork: 2,
  barrel: 3,
};

/** The other side of a duel, and everything in the air. Also draws the finale. */
export class DuelView {
  private readonly hull: Actor;
  private readonly targets: SpritePool;
  private readonly stumps: SpritePool;
  private readonly lookouts: SpritePool;
  private readonly hester: Actor;
  private readonly shots: SpritePool;
  private readonly markers: SpritePool;
  private readonly arc: AimArc;
  private readonly muzzle: Point = { x: 0, y: 0 };
  private jolt = 0;
  private hitSec = 0;
  private hitX = 0;
  private slump = 0;

  constructor(scene: Scene) {
    this.stumps = new SpritePool(scene, "stump", STILT_XS.length, 9.5);
    this.hull = createSprite(scene, "rival-hull", 10);
    this.targets = new SpritePool(scene, "target", TARGET_SLOTS, 11);
    this.lookouts = new SpritePool(scene, "lookout", LOOKOUT_SLOTS, 12);
    this.hester = createSprite(scene, "hester", 12);
    this.markers = new SpritePool(scene, "marker", SHOT_SLOTS, 23);
    this.arc = new AimArc(scene, 23.5);
    this.shots = new SpritePool(scene, "shot", SHOT_SLOTS, 24);
  }

  get counts(): { targets: number; shots: number; markers: number; arcDots: number } {
    return {
      targets: this.targets.active,
      shots: this.shots.active,
      markers: this.markers.active,
      arcDots: this.arc.active,
    };
  }

  /** Something hit the rival side: rock it, and startle whoever is nearest. */
  strike(x: number, heavy: boolean): void {
    this.jolt = heavy ? 1.6 : 1;
    this.hitSec = HIT_SEC;
    this.hitX = x;
  }

  calm(): void {
    this.jolt = 0;
    this.hitSec = 0;
  }

  sync(state: GameState, clock: ViewClock, meters: MeterBatch): void {
    const duel = state.phase === "fight" || state.phase === "finale" ? state.duel : null;
    this.targets.begin();
    this.stumps.begin();
    this.lookouts.begin();
    this.shots.begin();
    this.markers.begin();
    if (duel) {
      this.jolt = Math.max(0, this.jolt - clock.dt * 5);
      this.hitSec = Math.max(0, this.hitSec - clock.dt);
      const rock = clock.isFixed ? 0 : Math.sin(clock.sec * 46) * this.jolt * 5;
      if (duel.isFinale) {
        this.syncMill(state, duel, clock, rock);
      } else {
        this.syncRaft(duel, clock, rock);
      }
      this.syncTargets(duel, clock, rock, meters);
      for (const shot of duel.shots) {
        if (shot.active) {
          this.placeShot(shot, duel);
        }
      }
    }
    setVisible(this.hull, duel !== null);
    setVisible(this.hester, duel?.isFinale === true);
    this.targets.end();
    this.stumps.end();
    this.lookouts.end();
    this.shots.end();
    this.markers.end();
    this.syncArc(state, duel);
  }

  private syncRaft(duel: DuelState, clock: ViewClock, rock: number): void {
    const hull = duel.targets.find((target) => target.kind === "hull");
    if (!hull) {
      return;
    }
    useArt(this.hull, duelTargetArtId(hull, duel.rival));
    const bob = Math.sin(clock.sec * 1.1 + 2) * 2;
    pose(this.hull, hull.x + rock, hull.y + bob, 1, rock * 0.002);
    let index = 0;
    for (const gun of duel.targets) {
      if (gun.kind !== "gun") {
        continue;
      }
      // One gunner behind each pot, ducking when something lands close by.
      const x = gun.x + 44;
      const hurt = this.hitSec > 0 && Math.abs(this.hitX - x) < 70;
      const actor = nextRival(this.lookouts, duel.rival, false, hurt, clock.sec);
      if (actor) {
        const hop = hurt ? 0 : Math.abs(Math.sin(clock.sec * 2.2 + index * 1.7)) * 3;
        pose(actor, x + rock, hull.y - HULL_DECK_Y + bob - hop, 0.9, 0, true);
      }
      index += 1;
    }
  }

  private syncMill(state: GameState, duel: DuelState, clock: ViewClock, rock: number): void {
    const fallen = state.run.finaleStage > 0;
    this.slump = clock.ease(this.slump, fallen ? MILL_SLUMP : 0, 6);
    const y = MILL_Y + this.slump;
    useArt(this.hull, "hull/mill");
    pose(this.hull, MILL_X + rock, y);
    useArt(this.hester, "prop/hester");
    // She does not bob. She permits herself a small, disapproving nod.
    const thrown = duel.shots.some(
      (shot) => shot.active && shot.owner === "rival" && shot.ageSec < 0.25,
    );
    pose(this.hester, HESTER_X + rock, y - HESTER_ABOVE_MILL, 1, thrown ? -0.09 : 0, true);
    if (fallen) {
      for (const x of STILT_XS) {
        const stump = this.stumps.next();
        if (stump) {
          useArt(stump, "hull/stiltBroken");
          pose(stump, x, STUMP_Y, STUMP_SCALE);
        }
      }
    }
  }

  private syncTargets(duel: DuelState, clock: ViewClock, rock: number, meters: MeterBatch): void {
    const bob = duel.isFinale ? 0 : Math.sin(clock.sec * 1.1 + 2) * 2;
    for (const target of duel.targets) {
      if (target.kind === "hull") {
        continue;
      }
      const actor = this.targets.next();
      if (!actor) {
        break;
      }
      useArt(actor, duelTargetArtId(target, duel.rival));
      const stilt = target.kind === "stilt";
      const y = target.y + bob + (stilt ? STILT_SINK : 0);
      pose(actor, target.x + rock, y, stilt ? STILT_SCALE : 1, this.boil(target, clock));
      if (target.hp > 0 && target.hp < target.maxHp) {
        const top = target.y - target.h / 2 - (stilt ? -8 : 22);
        meters.add(target.x, top, 44, target.hp / target.maxHp, "mustard");
      }
    }
  }

  /** A teapot about to fire rattles its lid; a winch pin keeps turning. */
  private boil(target: DuelTarget, clock: ViewClock): number {
    if (target.kind === "gun" && target.hp > 0 && target.reloadSec < BOIL_SEC) {
      return Math.sin(clock.sec * 44) * 0.07;
    }
    return target.kind === "winchPin" && target.hp > 0 ? Math.sin(clock.sec * 1.6) * 0.14 : 0;
  }

  private placeShot(shot: Shot, duel: DuelState): void {
    const actor = this.shots.next();
    if (!actor) {
      return;
    }
    if (this.shots.isStale(SHOT_STAMP[shot.kind])) {
      useArt(actor, shotArtId(shot));
    }
    const spin = shot.kind === "paperwork" ? 3 : 6;
    const way = shot.vx >= 0 ? 1 : -1;
    pose(actor, shot.x, shot.y, SHOT_SCALE[shot.kind], shot.ageSec * spin * way);

    const left = shot.flightSec - shot.ageSec;
    if (shot.owner !== "rival" || left > MARKER_LEAD_SEC || duel.dimSec > 0) {
      return;
    }
    const marker = this.markers.next();
    if (marker) {
      useArt(marker, "prop/landingMarker");
      // Closes in as the shot does.
      const share = Math.max(0, left / MARKER_LEAD_SEC);
      pose(marker, shot.landX, shot.landY, 0.8 + 0.7 * share, share * 1.2);
    }
  }

  private syncArc(state: GameState, duel: DuelState | null): void {
    const { captain, run } = state;
    const gun =
      duel && captain.stationPartId >= 0 ? findPart(run.raft, captain.stationPartId) : null;
    if (!gun || !gunRig(gun) || gun.jamSec > 0 || captain.soggySec > 0) {
      this.arc.hide();
      return;
    }
    duelMuzzle(gun, this.muzzle);
    this.arc.show(this.muzzle, captain.aimDeg, WATERLINE_Y, gun.reloadSec <= 0);
  }
}
