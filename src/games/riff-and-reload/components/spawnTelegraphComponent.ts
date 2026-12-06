import { Component } from "excalibur";
import { SPAWN_TELEGRAPH_SEC, type EnemyArchetype } from "../config.ts";

export class SpawnTelegraphComponent extends Component {
  archetype: EnemyArchetype;
  remainingSec: number;
  totalSec: number;

  constructor(archetype: EnemyArchetype, durationSec = SPAWN_TELEGRAPH_SEC) {
    super();
    this.archetype = archetype;
    this.remainingSec = durationSec;
    this.totalSec = durationSec;
  }

  reset(archetype: EnemyArchetype, durationSec = SPAWN_TELEGRAPH_SEC): void {
    this.archetype = archetype;
    this.remainingSec = durationSec;
    this.totalSec = durationSec;
  }
}
