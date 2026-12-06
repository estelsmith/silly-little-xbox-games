import { Actor, FontCache, Scene, vec, type Engine, type System } from "excalibur";
import type { GameContext } from "../../../shared/types.ts";
import { MetalAudioEngine } from "../audio/metalAudio.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { GrenadeComponent } from "../components/grenadeComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { PickupComponent } from "../components/pickupComponent.ts";
import { isLiveActor } from "../components/poolableComponent.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { SpawnTelegraphComponent } from "../components/spawnTelegraphComponent.ts";
import { StageHazardComponent } from "../components/stageHazardComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  AMP_PILLAR_POSITIONS,
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  MAX_GRENADES,
  PERK_SELECT_LOCKOUT_SEC,
  PLAYER_MAX_HP,
  PYRO_BARREL_SLOTS,
  isBossArchetype,
  type EnemyArchetype,
} from "../config.ts";
import { createAimOverlayEntity } from "../entities/aimOverlayEntity.ts";
import { createAmpPillarEntity, createPyroBarrelEntity } from "../entities/arenaPropEntity.ts";
import { createPerkFloatingTextEntity } from "../entities/floatingTextEntity.ts";
import { createGrenadeEntity } from "../entities/grenadeEntity.ts";
import { createPlayerEntity } from "../entities/playerEntity.ts";
import {
  createDamageVignetteEntity,
  createStageOverlayEntity,
  getStageFloorGraphic,
  type StageSpotlightTargets,
} from "../entities/stageOverlayEntity.ts";
import { createTelegraphOverlayEntity } from "../entities/telegraphOverlayEntity.ts";
import {
  getComboTierInfo,
  MatchState,
  pickEdgeSpawnPoint,
  type PickupKind,
} from "../state/matchState.ts";
import {
  ENCORE_PERKS,
  rollEncorePerkChoices,
  type EncorePerkDefinition,
  type EncorePerkId,
} from "../state/perks.ts";
import { CombatSystem } from "../systems/combatSystem.ts";
import { EnemyAiSystem } from "../systems/enemyAiSystem.ts";
import { GrenadeSystem } from "../systems/grenadeSystem.ts";
import { LifetimeSystem } from "../systems/lifetimeSystem.ts";
import { PickupSystem } from "../systems/pickupSystem.ts";
import { PlayerControlSystem } from "../systems/playerControlSystem.ts";
import { SpawnWaveSystem } from "../systems/spawnWaveSystem.ts";
import { createRiffDebugHandle } from "./debugHandle.ts";
import { RiffEntityPools } from "./entityPools.ts";
import { ArenaHud } from "./hud.ts";
import { freezeActors, unfreezeActors, type SavedMotion } from "./pauseFreeze.ts";

export class RiffAndReloadScene extends Scene {
  private readonly state = new MatchState();
  private readonly audio: MetalAudioEngine;
  private readonly pools: RiffEntityPools;
  private readonly staticActors = new Set<Actor>();
  private hud: ArenaHud | null = null;
  private player: Actor | null = null;
  private playerControlSystem: PlayerControlSystem | null = null;
  private spawnSystem: SpawnWaveSystem | null = null;
  private ecsSystems: System[] = [];
  private readonly frozenMotion = new Map<Actor, SavedMotion>();
  private isMotionFrozen = false;
  private wasGameOverHandled = false;
  private wasGamepadConnected = false;
  private isActive = false;
  private initialized = false;

  constructor(private readonly context: GameContext) {
    super();
    const getSharedCtx = context.getAudioContext;
    this.audio = getSharedCtx
      ? new MetalAudioEngine(getSharedCtx, undefined, undefined, false)
      : new MetalAudioEngine();
    this.pools = new RiffEntityPools(this);
  }

  override onInitialize(_engine: Engine): void {
    if (this.initialized) {
      return;
    }
    this.initialized = true;

    // Register composable ECS systems backed by reusable entity pools & particle batching
    this.playerControlSystem = new PlayerControlSystem(
      this.world,
      this,
      this.context.input,
      this.state,
      this.audio,
      this.pools,
    );
    this.spawnSystem = new SpawnWaveSystem(
      this.world,
      this,
      this.state,
      {
        audio: this.audio,
        onOfferEncorePerk: () => {
          this.openPerkPicker();
        },
      },
      this.pools,
    );
    this.ecsSystems = [
      this.playerControlSystem,
      this.spawnSystem,
      new EnemyAiSystem(this.world, this, this.state, this.pools),
      new GrenadeSystem(this.world, this, this.state, this.audio, this.context.input, this.pools),
      new CombatSystem(this.world, this, this.state, this.audio, this.context.input, this.pools),
      new PickupSystem(this.world, this.state, this.audio, this, this.pools),
      new LifetimeSystem(this.world, this.state, this.pools),
    ];
    for (const system of this.ecsSystems) {
      this.world.add(system);
    }
  }

  override onActivate(): void {
    this.isActive = true;
    this.resetMatch();
    this.context.debug?.register(
      createRiffDebugHandle({
        state: this.state,
        getPlayer: () => this.player,
        getActors: () => this.actors,
        setSimFrozen: (frozen) => {
          this.setSimFrozen(frozen);
        },
        setDebugPanelPaused: (paused) => {
          this.setDebugPanelPaused(paused);
        },
        stepSimulationFrame: (dtMs) => {
          this.stepSimulationFrame(dtMs);
        },
        jumpToWave: (wave) => {
          this.spawnSystem?.jumpToWave(wave);
        },
        startMutatorWave: (mutatorId) => {
          this.clearEnemiesAndBullets();
          this.spawnSystem?.startMutatorWave(mutatorId);
        },
        spawnDebugEnemy: (archetype, x, y) => this.spawnDebugEnemy(archetype, x, y),
        spawnDebugPickup: (kind, x, y) => this.spawnDebugPickup(kind, x, y),
        spawnDebugGrenade: (x, y, fuseSec) => this.spawnDebugGrenade(x, y, fuseSec),
        clearEnemiesAndBullets: () => {
          this.clearEnemiesAndBullets();
        },
        setPaused: (paused) => {
          this.setPaused(paused);
        },
        openPerkPicker: () => {
          this.openPerkPicker(true);
        },
        setPerkEnabled: (perkId, enabled) => {
          this.setPerkEnabled(perkId, enabled);
        },
        setAllPerksEnabled: (enabled) => {
          this.setAllPerksEnabled(enabled);
        },
        triggerGameOver: () => {
          this.triggerGameOver();
        },
        restartMatch: () => {
          this.resetMatch();
          this.syncAudioPlayback();
        },
      }),
    );
    this.syncAudioPlayback();
  }

  private setCanvasCursor(cursor: "none" | "default"): void {
    const engine = this.engine as Engine | undefined;
    if (engine) {
      engine.canvas.style.cursor = cursor;
    }
  }

  private syncCanvasCursor(): void {
    const showCursor =
      this.state.isPaused ||
      this.state.isGameOver ||
      this.state.isChoosingPerk ||
      this.state.isDebugPanelPaused;
    this.setCanvasCursor(showCursor ? "default" : "none");
  }

  private syncAudioPlayback(): void {
    const shouldPlay =
      this.isActive &&
      !this.state.isPaused &&
      !this.state.isGameOver &&
      !this.state.isSimFrozen &&
      !this.state.isDebugPanelPaused;
    if (shouldPlay) {
      this.audio.start();
    } else {
      this.audio.stop();
    }
  }

  override onDeactivate(): void {
    this.isActive = false;
    this.context.debug?.unregister("riff-and-reload");
    this.setCanvasCursor("default");
    // Stop playback without disposing the shared AudioContext or decoded FLAC sample cache
    this.audio.stop();
    this.playerControlSystem?.reset();
    this.frozenMotion.clear();
    this.isMotionFrozen = false;
    this.wasGameOverHandled = false;
    this.wasGamepadConnected = false;
    this.staticActors.clear();
    this.clear();
    this.pools.clear();
    FontCache.clearCache();
    this.player = null;
    this.hud = null;
    this.camera.clearAllStrategies();
    this.camera.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2);
  }

  private syncMotionFreeze(): void {
    const shouldFreeze = this.state.isSimulationHalted;
    if (shouldFreeze) {
      freezeActors(this.actors, this.frozenMotion);
      this.isMotionFrozen = true;
    } else if (this.isMotionFrozen) {
      unfreezeActors(this.frozenMotion);
      this.isMotionFrozen = false;
    }
  }

  private setSimFrozen(frozen: boolean): void {
    if (this.state.isSimFrozen === frozen) {
      return;
    }
    this.state.isSimFrozen = frozen;
    this.syncMotionFreeze();
    this.syncAudioPlayback();
  }

  private setDebugPanelPaused(paused: boolean): void {
    if (this.state.isDebugPanelPaused === paused) {
      return;
    }
    this.state.isDebugPanelPaused = paused;
    if (!paused) {
      this.state.inputConsumedThisFrame = true;
    }
    this.syncMotionFreeze();
    this.syncCanvasCursor();
    this.syncAudioPlayback();
  }

  private stepSimulationFrame(dtMs = 16): void {
    if (this.state.isPaused || this.state.isGameOver || this.state.isChoosingPerk) {
      return;
    }
    const wasFrozen = this.state.isSimFrozen;
    const wasDebugPanelPaused = this.state.isDebugPanelPaused;
    if (wasFrozen || wasDebugPanelPaused) {
      this.state.isSimFrozen = false;
      this.state.isDebugPanelPaused = false;
      this.syncMotionFreeze();
    }
    for (const system of this.ecsSystems) {
      system.onUpdate(dtMs);
    }
    if (wasFrozen || wasDebugPanelPaused) {
      this.state.isSimFrozen = wasFrozen;
      this.state.isDebugPanelPaused = wasDebugPanelPaused;
      this.syncMotionFreeze();
    }
  }

  private clearEnemiesAndBullets(): void {
    this.pools.releaseCombatEntities();
    for (const actor of this.actors) {
      if (actor.isKilled || this.pools.isManagedEntity(actor)) {
        continue;
      }
      if (
        actor.has(EnemyComponent) ||
        actor.has(SpawnTelegraphComponent) ||
        actor.has(StageHazardComponent) ||
        actor.has(ProjectileComponent) ||
        actor.has(PickupComponent) ||
        actor.has(GrenadeComponent)
      ) {
        actor.kill();
      }
    }
    this.state.bossHp = 0;
    this.state.bossMaxHp = 0;
    this.state.bossEnraged = false;
    this.audio.setBossMode(false);
  }

  private spawnDebugEnemy(archetype: EnemyArchetype, x?: number, y?: number): Actor {
    if (typeof x === "number" && typeof y === "number") {
      const spawnX = Math.max(ARENA_MARGIN + 24, Math.min(ARENA_WIDTH - ARENA_MARGIN - 24, x));
      const spawnY = Math.max(ARENA_MARGIN + 24, Math.min(ARENA_HEIGHT - ARENA_MARGIN - 24, y));
      const enemy = this.pools.spawnEnemy(archetype, spawnX, spawnY);
      if (this.player) {
        enemy.rotation = Math.atan2(this.player.pos.y - spawnY, this.player.pos.x - spawnX);
      }
      return enemy;
    }

    const point = isBossArchetype(archetype)
      ? { x: ARENA_WIDTH / 2, y: 120 }
      : pickEdgeSpawnPoint();
    return this.pools.spawnTelegraph(archetype, point.x, point.y);
  }

  private spawnDebugPickup(kind: PickupKind, x?: number, y?: number): Actor {
    const spawnX =
      typeof x === "number"
        ? Math.max(ARENA_MARGIN + 24, Math.min(ARENA_WIDTH - ARENA_MARGIN - 24, x))
        : ARENA_WIDTH / 2 + 80;
    const spawnY =
      typeof y === "number"
        ? Math.max(ARENA_MARGIN + 24, Math.min(ARENA_HEIGHT - ARENA_MARGIN - 24, y))
        : ARENA_HEIGHT / 2;
    return this.pools.spawnPickup(kind, spawnX, spawnY);
  }

  private spawnDebugGrenade(x?: number, y?: number, fuseSec = 0.25): Actor {
    const spawnX =
      typeof x === "number"
        ? Math.max(ARENA_MARGIN + 24, Math.min(ARENA_WIDTH - ARENA_MARGIN - 24, x))
        : ARENA_WIDTH / 2 - 180;
    const spawnY =
      typeof y === "number"
        ? Math.max(ARENA_MARGIN + 24, Math.min(ARENA_HEIGHT - ARENA_MARGIN - 24, y))
        : ARENA_HEIGHT / 2;
    const grenade = createGrenadeEntity(spawnX, spawnY, 0, { speed: 0, fuseSec });
    this.add(grenade);
    return grenade;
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
    this.syncCanvasCursor();
    this.syncMotionFreeze();
  }

  private openPerkPicker(deterministic = false): void {
    if (this.state.isGameOver || this.state.isChoosingPerk) {
      return;
    }
    const choices = rollEncorePerkChoices(
      this.state.ownedPerks,
      3,
      deterministic ? () => 0 : Math.random,
    );
    if (choices.length === 0) {
      return;
    }
    this.state.perkChoices = choices;
    this.state.selectedPerkIndex = Math.floor((choices.length - 1) / 2);
    this.state.perkSelectLockoutSec = deterministic ? 0 : PERK_SELECT_LOCKOUT_SEC;
    this.state.isChoosingPerk = true;
    this.state.isPaused = false;
    this.syncCanvasCursor();
    this.syncMotionFreeze();
  }

  private setPerkEnabled(perkId: EncorePerkId, enabled: boolean): void {
    const alreadyOwned = this.state.ownedPerks.has(perkId);
    if (alreadyOwned === enabled) {
      return;
    }

    const player = this.player;
    const health = player?.get(HealthComponent);
    const weapon = player?.get(WeaponComponent);

    if (enabled) {
      this.state.ownedPerks.add(perkId);
      if (perkId === "overclocked_mag" && weapon) {
        weapon.setExtendedMagPerk(true);
      } else if (perkId === "shockwave_dash" && weapon) {
        weapon.dashCooldownMultiplier = 0.75;
      } else if (perkId === "mega_blast" && weapon) {
        weapon.maxGrenades = MAX_GRENADES + 1;
        weapon.addGrenade(1);
      } else if (perkId === "heavy_metal_jacket" && health) {
        health.increaseMaxHp(25, 35);
      } else if (perkId === "steady_hands" && weapon) {
        weapon.setSteadyHandsPerk(true);
      } else if (perkId === "quick_hands" && weapon) {
        weapon.setQuickHandsPerk(true);
      }
    } else {
      this.state.ownedPerks.delete(perkId);
      if (perkId === "overclocked_mag" && weapon) {
        weapon.setExtendedMagPerk(false);
      } else if (perkId === "shockwave_dash" && weapon) {
        weapon.dashCooldownMultiplier = 1;
      } else if (perkId === "mega_blast" && weapon) {
        weapon.maxGrenades = MAX_GRENADES;
        weapon.grenades = Math.min(weapon.grenades, weapon.maxGrenades);
      } else if (perkId === "heavy_metal_jacket" && health) {
        health.maxHp = PLAYER_MAX_HP;
        health.hp = Math.min(health.hp, health.maxHp);
      } else if (perkId === "steady_hands" && weapon) {
        weapon.setSteadyHandsPerk(false);
      } else if (perkId === "quick_hands" && weapon) {
        weapon.setQuickHandsPerk(false);
      }
    }
  }

  private setAllPerksEnabled(enabled: boolean): void {
    for (const perk of ENCORE_PERKS) {
      this.setPerkEnabled(perk.id, enabled);
    }
  }

  private applySelectedPerk(index: number): void {
    if (!this.state.isChoosingPerk || this.state.perkSelectLockoutSec > 0) {
      return;
    }
    const choice: EncorePerkDefinition | undefined = this.state.perkChoices[index];
    if (!choice) {
      return;
    }
    this.state.isChoosingPerk = false;
    this.state.perkSelectLockoutSec = 0;
    this.state.perkChoices = [];
    this.state.inputConsumedThisFrame = true;
    this.syncCanvasCursor();

    this.setPerkEnabled(choice.id, true);

    const player = this.player;
    if (player) {
      this.add(
        createPerkFloatingTextEntity(
          player.pos.x,
          player.pos.y - 34,
          choice.id,
          choice.title,
          choice.accentHex,
          22,
          1.2,
        ),
      );
    }
    this.context.uiSounds?.playConfirm();
    this.audio.playReloadPerfect();
    this.syncMotionFreeze();
  }

  private setPaused(paused: boolean): void {
    if (this.state.isPaused === paused || this.state.isChoosingPerk || this.state.isGameOver) {
      return;
    }
    this.state.isPaused = paused;
    if (paused) {
      this.state.selectedOverlayButtonIndex = 0;
    } else {
      this.state.inputConsumedThisFrame = true;
    }
    this.syncCanvasCursor();
    this.syncMotionFreeze();
    this.syncAudioPlayback();
  }

  private getStageSpotlightTargets(): StageSpotlightTargets {
    let bossPos: Actor["pos"] | undefined;
    for (const actor of this.actors) {
      if (isLiveActor(actor) && actor.has(EnemyComponent)) {
        const comp = actor.get(EnemyComponent);
        if (isBossArchetype(comp.archetype)) {
          bossPos = actor.pos;
          break;
        }
      }
    }
    return {
      playerPos: this.player && !this.player.isKilled ? this.player.pos : undefined,
      bossPos,
    };
  }

  private getPlayerHpRatio(): number {
    if (!this.player || this.player.isKilled) {
      return 1;
    }
    const health = this.player.get(HealthComponent);
    return health.maxHp > 0 ? health.hp / health.maxHp : 0;
  }

  private ensureStaticStageAndHud(): void {
    if (this.hud) {
      return;
    }

    // Arena floor (cached static grid) + reactive concert stage overlay + telegraphs + vignette
    const floor = new Actor({
      pos: vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2),
      width: ARENA_WIDTH,
      height: ARENA_HEIGHT,
      z: 0,
    });
    floor.graphics.use(getStageFloorGraphic());
    this.add(floor);
    this.add(createStageOverlayEntity(this.state, () => this.getStageSpotlightTargets()));
    this.add(createTelegraphOverlayEntity(this.world));
    this.add(createDamageVignetteEntity(this.state, () => this.getPlayerHpRatio()));

    // Solid 4x12 Amp Pillars persist across match retries
    for (const pos of AMP_PILLAR_POSITIONS) {
      this.add(createAmpPillarEntity(pos.x, pos.y));
    }

    this.hud = new ArenaHud(this, {
      onPrimaryAction: () => {
        if (this.state.isGameOver) {
          this.context.uiSounds?.playConfirm();
          this.resetMatch();
          this.syncAudioPlayback();
        } else if (this.state.isPaused) {
          this.context.uiSounds?.playConfirm();
          this.setPaused(false);
        }
      },
      onReturnToLauncher: () => {
        this.context.returnToLauncher();
      },
      onSelectPerk: (idx) => {
        this.applySelectedPerk(idx);
      },
      onHoverPerk: (idx) => {
        if (
          this.state.isChoosingPerk &&
          idx >= 0 &&
          idx < this.state.perkChoices.length &&
          idx !== this.state.selectedPerkIndex
        ) {
          this.state.selectedPerkIndex = idx;
          this.context.uiSounds?.playMove();
        }
      },
      onHoverOverlayButton: (idx) => {
        if (
          (this.state.isPaused || this.state.isGameOver) &&
          (idx === 0 || idx === 1) &&
          idx !== this.state.selectedOverlayButtonIndex
        ) {
          this.state.selectedOverlayButtonIndex = idx;
          this.context.uiSounds?.playMove();
        }
      },
    });

    this.pools.attachAndWarm();

    this.staticActors.clear();
    for (const actor of this.actors) {
      this.staticActors.add(actor);
    }
  }

  private clearTransientActors(): void {
    this.pools.releaseAll();
    for (const actor of [...this.actors]) {
      if (!this.staticActors.has(actor) && !this.pools.isManagedEntity(actor) && !actor.isKilled) {
        actor.kill();
      }
    }
  }

  private resetMatch(): void {
    const wasDebugPanelPaused = this.state.isDebugPanelPaused;
    this.ensureStaticStageAndHud();
    this.clearTransientActors();
    this.frozenMotion.clear();
    this.isMotionFrozen = false;
    this.wasGameOverHandled = false;
    this.wasGamepadConnected = this.context.input.getSnapshot().gamepadConnected;
    this.state.reset();
    this.state.isDebugPanelPaused = wasDebugPanelPaused;
    this.state.inputConsumedThisFrame = true;
    this.hud?.reset();
    this.audio.resetArrangement();
    this.audio.setBossMode(false);
    this.audio.setOverdrive(false);
    this.audio.setIntensity(0);
    this.playerControlSystem?.reset();
    this.spawnSystem?.reset();
    this.camera.clearAllStrategies();
    this.camera.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2);

    // 2 starting Explosive Pyro Barrels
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
    this.syncMotionFreeze();
    this.syncCanvasCursor();
  }

  override onPreUpdate(_engine: Engine, elapsedMs: number): void {
    const snapshot = this.context.input.getSnapshot();

    // Auto-pause if an active Xbox controller disconnects mid-match (e.g., dead battery)
    if (
      this.wasGamepadConnected &&
      !snapshot.gamepadConnected &&
      !this.state.isPaused &&
      !this.state.isGameOver &&
      !this.state.isChoosingPerk &&
      !this.state.isSimFrozen &&
      !this.state.isDebugPanelPaused
    ) {
      this.setPaused(true);
    }
    this.wasGamepadConnected = snapshot.gamepadConnected;

    // Safety invariant: if player HP reached 0 from any source, always enter Game Over
    if (this.player && !this.state.isGameOver && this.player.get(HealthComponent).isDead) {
      this.triggerGameOver();
    }

    // Micro-hitstop & damage vignette decay (only when actively playing)
    if (
      !this.state.isPaused &&
      !this.state.isGameOver &&
      !this.state.isChoosingPerk &&
      !this.state.isSimFrozen &&
      !this.state.isDebugPanelPaused
    ) {
      if (this.state.hitstopTimerSec > 0) {
        this.state.hitstopTimerSec = Math.max(0, this.state.hitstopTimerSec - elapsedMs / 1000);
      }
      if (this.state.damageFlashTimerSec > 0) {
        this.state.damageFlashTimerSec = Math.max(
          0,
          this.state.damageFlashTimerSec - elapsedMs / 1000,
        );
      }
    }
    this.syncMotionFreeze();

    if (this.state.isGameOver) {
      if (!this.wasGameOverHandled) {
        this.wasGameOverHandled = true;
        this.state.selectedOverlayButtonIndex = 0;
        this.syncCanvasCursor();
        this.audio.stop();
      }
      if (snapshot.justPressed.left || snapshot.justPressed.right) {
        this.state.selectedOverlayButtonIndex = this.state.selectedOverlayButtonIndex === 0 ? 1 : 0;
        this.context.uiSounds?.playMove();
      } else if (snapshot.justPressed.confirm) {
        if (this.state.selectedOverlayButtonIndex === 1) {
          this.context.returnToLauncher();
        } else {
          this.context.uiSounds?.playConfirm();
          this.resetMatch();
          this.syncAudioPlayback();
        }
      } else if (snapshot.justPressed.cancel || snapshot.justPressed.pause) {
        this.context.returnToLauncher();
      }
    } else if (this.state.isChoosingPerk) {
      if (this.state.perkSelectLockoutSec > 0) {
        this.state.perkSelectLockoutSec = Math.max(
          0,
          this.state.perkSelectLockoutSec - elapsedMs / 1000,
        );
      }
      const count = Math.max(1, this.state.perkChoices.length);
      const canNavigate =
        this.state.perkSelectLockoutSec <= Math.max(0, PERK_SELECT_LOCKOUT_SEC - 0.3);
      if (canNavigate && snapshot.justPressed.left) {
        const nextIndex = (this.state.selectedPerkIndex + count - 1) % count;
        if (nextIndex !== this.state.selectedPerkIndex) {
          this.state.selectedPerkIndex = nextIndex;
          this.context.uiSounds?.playMove();
        }
      } else if (canNavigate && snapshot.justPressed.right) {
        const nextIndex = (this.state.selectedPerkIndex + 1) % count;
        if (nextIndex !== this.state.selectedPerkIndex) {
          this.state.selectedPerkIndex = nextIndex;
          this.context.uiSounds?.playMove();
        }
      } else if (this.state.perkSelectLockoutSec <= 0 && snapshot.justPressed.confirm) {
        this.applySelectedPerk(this.state.selectedPerkIndex);
      }
    } else if (this.state.isPaused) {
      if (snapshot.justPressed.left || snapshot.justPressed.right) {
        this.state.selectedOverlayButtonIndex = this.state.selectedOverlayButtonIndex === 0 ? 1 : 0;
        this.context.uiSounds?.playMove();
      } else if (snapshot.justPressed.pause || snapshot.justPressed.cancel) {
        this.context.uiSounds?.playBack();
        this.setPaused(false);
      } else if (snapshot.justPressed.confirm) {
        if (this.state.selectedOverlayButtonIndex === 1) {
          this.context.returnToLauncher();
        } else {
          this.context.uiSounds?.playConfirm();
          this.setPaused(false);
        }
      }
    } else if (snapshot.justPressed.pause) {
      this.setPaused(true);
    }

    if (
      this.player &&
      !this.state.isPaused &&
      !this.state.isGameOver &&
      !this.state.isChoosingPerk &&
      !this.state.isSimFrozen &&
      !this.state.isDebugPanelPaused
    ) {
      const tierUp = this.state.consumeTierUpMultiplier();
      if (tierUp !== null) {
        const tierInfo = getComboTierInfo(tierUp);
        this.pools.spawnFloatingText(
          this.player.pos.x,
          this.player.pos.y - 38,
          `${String(tierUp)}x ${tierInfo.rank}!`,
          tierInfo.colorHex,
          tierUp >= 6 ? 24 : 21,
          1.05,
        );
        this.pools.spawnShockwaveRing(
          this.player.pos.x,
          this.player.pos.y,
          54 + tierUp * 4,
          tierInfo.colorHex,
          0.24,
          2.5,
        );
      }
    }

    if (this.player && this.hud) {
      const health = this.player.get(HealthComponent);
      const weapon = this.player.get(WeaponComponent);
      this.hud.sync(health.hp, health.maxHp, weapon, this.state, elapsedMs / 1000);
    }
  }
}
