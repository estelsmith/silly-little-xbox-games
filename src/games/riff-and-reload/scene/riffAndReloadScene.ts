import { Actor, Color, Scene, vec, type Engine, type System } from "excalibur";
import type { GameContext } from "../../../shared/types.ts";
import { MetalAudioEngine } from "../audio/metalAudio.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { SpawnTelegraphComponent } from "../components/spawnTelegraphComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  AMP_PILLAR_POSITIONS,
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  PYRO_BARREL_SLOTS,
  type EnemyArchetype,
} from "../config.ts";
import { createAimOverlayEntity } from "../entities/aimOverlayEntity.ts";
import { createAmpPillarEntity, createPyroBarrelEntity } from "../entities/arenaPropEntity.ts";
import { createEnemyEntity } from "../entities/enemyEntity.ts";
import { createFloatingTextEntity } from "../entities/floatingTextEntity.ts";
import { createPlayerEntity } from "../entities/playerEntity.ts";
import { createStageOverlayEntity } from "../entities/stageOverlayEntity.ts";
import { MatchState } from "../state/matchState.ts";
import { rollEncorePerkChoices, type EncorePerkDefinition } from "../state/perks.ts";
import { CombatSystem } from "../systems/combatSystem.ts";
import { EnemyAiSystem } from "../systems/enemyAiSystem.ts";
import { GrenadeSystem } from "../systems/grenadeSystem.ts";
import { LifetimeSystem } from "../systems/lifetimeSystem.ts";
import { PickupSystem } from "../systems/pickupSystem.ts";
import { PlayerControlSystem } from "../systems/playerControlSystem.ts";
import { SpawnWaveSystem } from "../systems/spawnWaveSystem.ts";
import { createRiffDebugHandle } from "./debugHandle.ts";
import { ArenaHud } from "./hud.ts";
import { freezeActors, unfreezeActors, type SavedMotion } from "./pauseFreeze.ts";

export class RiffAndReloadScene extends Scene {
  private readonly state = new MatchState();
  private readonly audio = new MetalAudioEngine();
  private hud: ArenaHud | null = null;
  private player: Actor | null = null;
  private playerControlSystem: PlayerControlSystem | null = null;
  private spawnSystem: SpawnWaveSystem | null = null;
  private ecsSystems: System[] = [];
  private frozenMotion = new Map<Actor, SavedMotion>();
  private wasFrozenForGameOver = false;
  private wasHitstopped = false;
  private initialized = false;

  constructor(private readonly context: GameContext) {
    super();
  }

  override onInitialize(_engine: Engine): void {
    if (this.initialized) {
      return;
    }
    this.initialized = true;

    // Register composable ECS systems
    this.playerControlSystem = new PlayerControlSystem(
      this.world,
      this,
      this.context.input,
      this.state,
      this.audio,
    );
    this.spawnSystem = new SpawnWaveSystem(this.world, this, this.state, {
      audio: this.audio,
      onOfferEncorePerk: () => {
        this.openPerkPicker();
      },
    });
    this.ecsSystems = [
      this.playerControlSystem,
      this.spawnSystem,
      new EnemyAiSystem(this.world, this, this.state),
      new GrenadeSystem(this.world, this, this.state, this.audio, this.context.input),
      new CombatSystem(this.world, this, this.state, this.audio, this.context.input),
      new PickupSystem(this.world, this.state, this.audio, this),
      new LifetimeSystem(this.world, this.state),
    ];
    for (const system of this.ecsSystems) {
      this.world.add(system);
    }
  }

  override onActivate(): void {
    this.resetMatch();
    this.audio.start();
    this.context.debug?.register(
      createRiffDebugHandle({
        state: this.state,
        getPlayer: () => this.player,
        getActors: () => this.actors,
        setSimFrozen: (frozen) => {
          this.setSimFrozen(frozen);
        },
        stepSimulationFrame: (dtMs) => {
          this.stepSimulationFrame(dtMs);
        },
        jumpToWave: (wave) => {
          this.spawnSystem?.jumpToWave(wave);
        },
        spawnDebugEnemy: (archetype, x, y) => this.spawnDebugEnemy(archetype, x, y),
        clearEnemiesAndBullets: () => {
          this.clearEnemiesAndBullets();
        },
        setPaused: (paused) => {
          this.setPaused(paused);
        },
        openPerkPicker: () => {
          this.openPerkPicker(true);
        },
        triggerGameOver: () => {
          this.triggerGameOver();
        },
        restartMatch: () => {
          this.resetMatch();
          this.audio.start();
        },
      }),
    );
  }

  private setCanvasCursor(cursor: "none" | "default"): void {
    const engine = this.engine as Engine | undefined;
    if (engine) {
      engine.canvas.style.cursor = cursor;
    }
  }

  override onDeactivate(): void {
    this.context.debug?.unregister("riff-and-reload");
    this.setCanvasCursor("default");
    this.audio.dispose();
    this.playerControlSystem?.reset();
    this.frozenMotion.clear();
    this.clear();
    this.player = null;
    this.hud = null;
    this.camera.clearAllStrategies();
    this.camera.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2);
  }

  private setSimFrozen(frozen: boolean): void {
    if (this.state.isSimFrozen === frozen) {
      return;
    }
    this.state.isSimFrozen = frozen;
    if (frozen) {
      if (!this.state.isPaused && !this.state.isGameOver && !this.state.isChoosingPerk) {
        this.frozenMotion = freezeActors(this.actors);
        this.audio.stop();
      }
    } else if (!this.state.isPaused && !this.state.isGameOver && !this.state.isChoosingPerk) {
      unfreezeActors(this.frozenMotion);
      this.audio.start();
    }
  }

  private stepSimulationFrame(dtMs = 16): void {
    if (this.state.isPaused || this.state.isGameOver || this.state.isChoosingPerk) {
      return;
    }
    const wasFrozen = this.state.isSimFrozen;
    if (wasFrozen) {
      unfreezeActors(this.frozenMotion);
      this.state.isSimFrozen = false;
    }
    for (const system of this.ecsSystems) {
      system.onUpdate(dtMs);
    }
    if (wasFrozen) {
      this.state.isSimFrozen = true;
      this.frozenMotion = freezeActors(this.actors);
    }
  }

  private clearEnemiesAndBullets(): void {
    for (const actor of this.actors) {
      if (
        actor.has(EnemyComponent) ||
        actor.has(SpawnTelegraphComponent) ||
        actor.has(ProjectileComponent)
      ) {
        actor.kill();
      }
    }
    this.state.bossHp = 0;
    this.state.bossMaxHp = 0;
    this.audio.setBossMode(false);
  }

  private spawnDebugEnemy(archetype: EnemyArchetype, x?: number, y?: number): Actor {
    const spawnX =
      typeof x === "number"
        ? Math.max(ARENA_MARGIN + 24, Math.min(ARENA_WIDTH - ARENA_MARGIN - 24, x))
        : ARENA_WIDTH / 2 + 200;
    const spawnY =
      typeof y === "number"
        ? Math.max(ARENA_MARGIN + 24, Math.min(ARENA_HEIGHT - ARENA_MARGIN - 24, y))
        : ARENA_HEIGHT / 2 - 120;
    const enemy = createEnemyEntity(archetype, spawnX, spawnY);
    if (this.player) {
      enemy.rotation = Math.atan2(this.player.pos.y - spawnY, this.player.pos.x - spawnX);
    }
    this.add(enemy);
    return enemy;
  }

  private triggerGameOver(): void {
    const health = this.player?.get(HealthComponent);
    if (health) {
      health.hp = 0;
    }
    this.state.persistRecord();
    this.state.isPaused = false;
    this.state.isChoosingPerk = false;
    this.state.isGameOver = true;
  }

  private openPerkPicker(deterministic = false): void {
    if (this.state.isGameOver || this.state.isChoosingPerk) {
      return;
    }
    this.state.perkChoices = rollEncorePerkChoices(
      this.state.ownedPerks,
      3,
      deterministic ? () => 0 : Math.random,
    );
    this.state.selectedPerkIndex = 1;
    this.state.isChoosingPerk = true;
    this.state.isPaused = false;
    this.setCanvasCursor("default");
    if (!this.state.isSimFrozen) {
      this.frozenMotion = freezeActors(this.actors);
    }
  }

  private applySelectedPerk(index: number): void {
    if (!this.state.isChoosingPerk) {
      return;
    }
    const choice: EncorePerkDefinition | undefined = this.state.perkChoices[index];
    if (!choice) {
      return;
    }
    this.state.ownedPerks.add(choice.id);
    this.state.isChoosingPerk = false;
    this.state.perkChoices = [];
    this.state.inputConsumedThisFrame = true;
    this.setCanvasCursor("none");

    const player = this.player;
    const health = player?.get(HealthComponent);
    const weapon = player?.get(WeaponComponent);

    if (choice.id === "overclocked_mag" && weapon) {
      weapon.applyExtendedMagPerk();
    } else if (choice.id === "shockwave_dash" && weapon) {
      weapon.dashCooldownMultiplier = 0.75;
    } else if (choice.id === "mega_blast" && weapon) {
      weapon.maxGrenades += 1;
      weapon.addGrenade(1);
    } else if (choice.id === "heavy_metal_jacket" && health) {
      health.increaseMaxHp(25, 35);
    }

    if (player) {
      this.add(
        createFloatingTextEntity(
          player.pos.x,
          player.pos.y - 34,
          `PERK: ${choice.title}!`,
          choice.accentHex,
          22,
          1.2,
        ),
      );
    }
    this.audio.playReloadPerfect();

    if (!this.state.isSimFrozen) {
      unfreezeActors(this.frozenMotion);
    }
  }

  private setPaused(paused: boolean): void {
    if (this.state.isPaused === paused || this.state.isChoosingPerk) {
      return;
    }
    this.state.isPaused = paused;
    if (paused) {
      this.setCanvasCursor("default");
      if (!this.state.isSimFrozen) {
        this.frozenMotion = freezeActors(this.actors);
        this.audio.stop();
      }
    } else {
      this.setCanvasCursor("none");
      this.state.inputConsumedThisFrame = true;
      if (!this.state.isSimFrozen) {
        unfreezeActors(this.frozenMotion);
        this.audio.start();
      }
    }
  }

  private resetMatch(): void {
    this.clear();
    this.frozenMotion.clear();
    this.wasFrozenForGameOver = false;
    this.wasHitstopped = false;
    this.state.reset();
    this.state.inputConsumedThisFrame = true;
    this.audio.setBossMode(false);
    this.audio.setOverdrive(false);
    this.audio.setIntensity(0);
    this.playerControlSystem?.reset();
    this.spawnSystem?.reset();
    this.camera.clearAllStrategies();
    this.camera.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2);
    this.setCanvasCursor("none");

    // Arena floor + concert stage overlay (grid, spotlights, beat border)
    const floor = new Actor({
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2),
      width: ARENA_WIDTH,
      height: ARENA_HEIGHT,
      color: Color.fromHex("#0e0c14"),
      z: 0,
    });
    this.add(floor);
    this.add(createStageOverlayEntity(this.state));

    // Tactical Props: 4 solid 4x12 Amp Pillars + 2 starting Explosive Pyro Barrels
    for (const pos of AMP_PILLAR_POSITIONS) {
      this.add(createAmpPillarEntity(pos.x, pos.y));
    }
    for (let i = 0; i < 2; i += 1) {
      const slot = PYRO_BARREL_SLOTS[i];
      if (slot) {
        this.add(createPyroBarrelEntity(slot.x, slot.y));
      }
    }

    this.player = createPlayerEntity();
    // Brief grace cooldown so clicking the launcher card doesn't fire a stray shot on frame 1
    this.player.get(WeaponComponent).fireCooldownSec = 0.2;
    this.add(this.player);
    this.add(createAimOverlayEntity(this.player, this.state));

    this.hud = new ArenaHud(this, {
      onPrimaryAction: () => {
        if (this.state.isGameOver) {
          this.resetMatch();
          this.audio.start();
        } else if (this.state.isPaused) {
          this.setPaused(false);
        }
      },
      onReturnToLauncher: () => {
        this.context.returnToLauncher();
      },
      onSelectPerk: (idx) => {
        this.applySelectedPerk(idx);
      },
    });
  }

  override onPreUpdate(_engine: Engine, elapsedMs: number): void {
    const snapshot = this.context.input.getSnapshot();

    // Micro-hitstop handling for big kills (only when actively playing)
    if (!this.state.isPaused && !this.state.isGameOver && !this.state.isChoosingPerk) {
      if (this.state.hitstopTimerSec > 0) {
        this.state.hitstopTimerSec = Math.max(0, this.state.hitstopTimerSec - elapsedMs / 1000);
        if (!this.wasHitstopped && !this.state.isSimFrozen) {
          this.wasHitstopped = true;
          this.frozenMotion = freezeActors(this.actors);
        }
      } else if (this.wasHitstopped) {
        this.wasHitstopped = false;
        if (!this.state.isSimFrozen) {
          unfreezeActors(this.frozenMotion);
        }
      }
    }

    if (this.state.isGameOver) {
      if (!this.wasFrozenForGameOver) {
        this.wasFrozenForGameOver = true;
        this.setCanvasCursor("default");
        if (!this.state.isSimFrozen && !this.state.isPaused) {
          this.frozenMotion = freezeActors(this.actors);
        }
        this.audio.stop();
      }
      if (snapshot.justPressed.confirm) {
        this.resetMatch();
        this.audio.start();
      } else if (snapshot.justPressed.cancel || snapshot.justPressed.pause) {
        this.context.returnToLauncher();
      }
    } else if (this.state.isChoosingPerk) {
      const count = Math.max(1, this.state.perkChoices.length);
      if (snapshot.justPressed.left) {
        this.state.selectedPerkIndex = (this.state.selectedPerkIndex + count - 1) % count;
      } else if (snapshot.justPressed.right) {
        this.state.selectedPerkIndex = (this.state.selectedPerkIndex + 1) % count;
      } else if (snapshot.justPressed.confirm) {
        this.applySelectedPerk(this.state.selectedPerkIndex);
      }
    } else if (this.state.isPaused) {
      if (snapshot.justPressed.pause || snapshot.justPressed.confirm) {
        this.setPaused(false);
      } else if (snapshot.justPressed.cancel) {
        this.context.returnToLauncher();
      }
    } else if (snapshot.justPressed.pause) {
      this.setPaused(true);
    }

    if (this.player && this.hud) {
      const health = this.player.get(HealthComponent);
      const weapon = this.player.get(WeaponComponent);
      this.hud.sync(health.hp, health.maxHp, weapon, this.state);
    }
  }
}
