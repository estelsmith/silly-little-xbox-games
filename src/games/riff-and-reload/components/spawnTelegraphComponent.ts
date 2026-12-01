import { Component } from "excalibur";
import { SPAWN_TELEGRAPH_SEC, type EnemyArchetype } from "../config.ts";

export class SpawnTelegraphComponent extends Component {
  readonly archetype: EnemyArchetype;
  remainingSec: number;
  readonly totalSec: number;

  constructor(archetype: EnemyArchetype, durationSec = SPAWN_TELEGRAPH_SEC) {
    super();
    this.archetype = archetype;
    this.remainingSec = durationSec;
    this.totalSec = durationSec;
  }
}
