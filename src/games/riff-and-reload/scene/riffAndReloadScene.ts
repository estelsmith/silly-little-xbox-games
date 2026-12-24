import { Actor, FontCache, Scene, vec, type Engine, type Query, type System } from "excalibur";
import type { InputBinding } from "../../../shared/input.ts";
import type { GameContext } from "../../../shared/types.ts";
import { MetalAudioEngine } from "../audio/metalAudio.ts";
import { ArenaPropComponent } from "../components/arenaPropComponent.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { GrenadeComponent } from "../components/grenadeComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { PickupComponent } from "../components/pickupComponent.ts";
import { PlayerComponent, type PlayerSlot } from "../components/playerComponent.ts";
import { subscribeVisibilityChange } from "../../../shared/audio.ts";
import {
  detachNonLabelGraphics,
  flushSceneQueries,
  freezeActors,
  isLiveActor,
  unfreezeActors,
  type SavedMotion,
} from "../../../shared/poolable.ts";
import { clearCachedUiFonts } from "../../../shared/ui.ts";
import { ProjectileComponent } from "../components/projectileComponent.ts";
import { SpawnTelegraphComponent } from "../components/spawnTelegraphComponent.ts";
import { StageHazardComponent } from "../components/stageHazardComponent.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  AMP_PILLAR_POSITIONS,
  ARENA_HEIGHT,
  ARENA_MARGIN,
  ARENA_WIDTH,
  GAME_OVER_LOCKOUT_SEC,
  MAX_GRENADES,
  PERK_SELECT_LOCKOUT_SEC,
  PLAYER_MAX_HP,
  PYRO_BARREL_SLOTS,
  isBossArchetype,
  type EnemyArchetype,
} from "../config.ts";
import { createAimOverlayEntity } from "../entities/aimOverlayEntity.ts";
import {
  clearArenaPropGraphicCache,
  createAmpPillarEntity,
  createPyroBarrelEntity,
} from "../entities/arenaPropEntity.ts";
import { clearBulletGraphicCache } from "../entities/bulletEntity.ts";
import { clearEnemyGraphicCache } from "../entities/enemyEntity.ts";
import { createPerkFloatingTextEntity } from "../entities/floatingTextEntity.ts";
import { clearGrenadeGraphicCache } from "../entities/grenadeEntity.ts";
import { clearPickupGraphicCache } from "../entities/pickupEntity.ts";
import { clearPlayerGraphicCache, createPlayerEntity } from "../entities/playerEntity.ts";
import { clearSpawnTelegraphGraphicCache } from "../entities/spawnTelegraphEntity.ts";
import {
  clearStageFloorGraphicCache,
  createDamageVignetteEntity,
  createStageFloorEntity,
  createStageOverlayEntity,
  type StageSpotlightTargets,
} from "../entities/stageOverlayEntity.ts";
import { createTelegraphOverlayEntity } from "../entities/telegraphOverlayEntity.ts";
import { clearVfxGraphicCache } from "../entities/vfxEntity.ts";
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
import { handlePlayerDamaged, isPlayerAlive } from "../systems/arenaCollision.ts";
import { createRiffDebugHandle } from "./debugHandle.ts";
import { RiffEntityPools } from "./entityPools.ts";
import { ArenaHud, clearPauseGuideCardCache, type HudPlayerSnapshot } from "./hud.ts";
import { clearPerkIconCache } from "./perkIcons.ts";
import { clearWeaponHudIconCache } from "./weaponHudIcons.ts";

function bindingsEqual(a: InputBinding | null, b: InputBinding | null): boolean {
  if (!a || !b || a.kind !== b.kind) {
    return false;
  }
  return a.kind === "keyboard-mouse" || (b.kind === "gamepad" && a.index === b.index);
}

export class RiffAndReloadScene extends Scene {
  private readonly state = new MatchState();
  private readonly audio: MetalAudioEngine;
  private readonly pools: RiffEntityPools;
  private readonly staticActors = new Set<Actor>();
  private readonly ampPillars: Actor[] = [];
  private readonly activePlayersScratch: Actor[] = [];
  private readonly spotlightTargetsScratch: { playerPos?: Actor["pos"]; bossPos?: Actor["pos"] } =
    {};
  private readonly p2HudSnapshotScratch: {
    hp: number;
    maxHp: number;
    weapon: WeaponComponent | null;
    isDowned: boolean;
  } = { hp: 0, maxHp: 1, weapon: null, isDowned: false };
  private readonly coopSyncScratch: { p1Downed: boolean; p2: HudPlayerSnapshot | null } = {
    p1Downed: false,
    p2: null,
  };
  private enemyQuery: Query<typeof EnemyComponent> | null = null;
  private hud: ArenaHud | null = null;
  private player: Actor | null = null;
  private player2: Actor | null = null;
  private player2AimOverlay: Actor | null = null;
  private pendingPerkChoices: [EncorePerkDefinition | null, EncorePerkDefinition | null] = [
    null,
    null,
  ];
  private playerControlSystem: PlayerControlSystem | null = null;
  private spawnSystem: SpawnWaveSystem | null = null;
  private clearableSystems: { clearScratch(): void }[] = [];
  private ecsSystems: System[] = [];
  private readonly frozenMotion = new Map<Actor, SavedMotion>();
  private isMotionFrozen = false;
  private wasGameOverHandled = false;
  private wasGamepadConnected = false;
  private readonly prevConnectedGamepads = new Set<number>();
  private suppressInitialLobbyConfirm = false;
  private unsubscribeVisibility: (() => void) | null = null;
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
    this.enemyQuery = this.world.query([EnemyComponent]);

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
    const enemyAiSystem = new EnemyAiSystem(this.world, this, this.state, this.pools);
    const grenadeSystem = new GrenadeSystem(
      this.world,
      this,
      this.state,
      this.audio,
      this.context.input,
      this.pools,
    );
    const combatSystem = new CombatSystem(
      this.world,
      this,
      this.state,
      this.audio,
      this.context.input,
      this.pools,
    );
    const pickupSystem = new PickupSystem(this.world, this.state, this.audio, this, this.pools);
    const lifetimeSystem = new LifetimeSystem(this.world, this.state, this.pools);

    this.clearableSystems = [
      this.playerControlSystem,
      enemyAiSystem,
      grenadeSystem,
      combatSystem,
      pickupSystem,
      lifetimeSystem,
    ];
    this.ecsSystems = [
      this.playerControlSystem,
      this.spawnSystem,
      enemyAiSystem,
      grenadeSystem,
      combatSystem,
      pickupSystem,
      lifetimeSystem,
    ];
    for (const system of this.ecsSystems) {
      this.world.add(system);
    }
  }

  override onActivate(): void {
    this.isActive = true;
    this.attachVisibilityListener();
    this.audio.prewarmSamples();
    this.resetMatch({ enterLobby: true });
    this.context.debug?.register(
      createRiffDebugHandle({
        state: this.state,
        getPlayer: () => this.player,
        getPlayers: () => this.getActivePlayers(),
        getActors: () => this.actors,
        startFromLobby: () => {
          this.startFromLobby();
        },
        setCoopEnabled: (enabled) => {
          this.setCoopEnabled(enabled);
        },
        downPlayer: (slot) => {
          this.downPlayer(slot);
        },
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
          this.clearEnemiesAndBullets();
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
        setPerkEnabled: (perkId, enabled, slot) => {
          this.setPerkEnabled(perkId, enabled, slot ?? 0);
        },
        setAllPerksEnabled: (enabled, slot) => {
          this.setAllPerksEnabled(enabled, slot ?? 0);
        },
        triggerGameOver: () => {
          this.triggerGameOver(true);
        },
        restartMatch: () => {
          this.resetMatch({ enterLobby: false, preserveCoop: true });
          this.syncAudioPlayback();
        },
      }),
    );
    this.syncAudioPlayback();
  }

  private attachVisibilityListener(): void {
    if (this.unsubscribeVisibility) {
      return;
    }
    this.unsubscribeVisibility = subscribeVisibilityChange(() => {
      this.syncAudioPlayback();
    });
  }

  private detachVisibilityListener(): void {
    this.unsubscribeVisibility?.();
    this.unsubscribeVisibility = null;
  }

  private getActivePlayers(): readonly Actor[] {
    const list = this.activePlayersScratch;
    list.length = 0;
    if (this.player && !this.player.isKilled) {
      list.push(this.player);
    }
    if (this.player2 && !this.player2.isKilled) {
      list.push(this.player2);
    }
    return list;
  }

  private getPrimaryAlivePlayer(): Actor | null {
    if (this.player && isPlayerAlive(this.player)) {
      return this.player;
    }
    if (this.player2 && isPlayerAlive(this.player2)) {
      return this.player2;
    }
    if (this.player && !this.player.isKilled) {
      return this.player;
    }
    if (this.player2 && !this.player2.isKilled) {
      return this.player2;
    }
    return null;
  }

  private getPlayerBySlot(slot: PlayerSlot): Actor | null {
    return slot === 1 ? this.player2 : this.player;
  }

  private setCanvasCursor(cursor: "none" | "default"): void {
    const engine = this.engine as Engine | undefined;
    if (engine) {
      engine.canvas.style.cursor = cursor;
    }
  }

  private syncCanvasCursor(): void {
    const showCursor =
      this.state.isLobby ||
      this.state.isPaused ||
      this.state.isGameOver ||
      this.state.isChoosingPerk ||
      this.state.isDebugPanelPaused;
    this.setCanvasCursor(showCursor ? "default" : "none");
  }

  private syncAudioPlayback(): void {
    const isDocumentHidden = typeof document !== "undefined" && document.hidden;
    const shouldPlay =
      this.isActive &&
      !isDocumentHidden &&
      !this.state.isLobby &&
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
    this.detachVisibilityListener();
    this.context.debug?.unregister("riff-and-reload");
    this.setCanvasCursor("default");
    this.audio.dispose();
    this.activePlayersScratch.length = 0;
    this.spotlightTargetsScratch.playerPos = undefined;
    this.spotlightTargetsScratch.bossPos = undefined;
    this.p2HudSnapshotScratch.weapon = null;
    this.coopSyncScratch.p2 = null;
    this.playerControlSystem?.reset();
    this.spawnSystem?.reset();
    for (const system of this.clearableSystems) {
      system.clearScratch();
    }
    this.frozenMotion.clear();
    this.isMotionFrozen = false;
    this.wasGameOverHandled = false;
    this.wasGamepadConnected = false;
    this.prevConnectedGamepads.clear();
    this.pendingPerkChoices = [null, null];
    this.ampPillars.length = 0;
    this.staticActors.clear();
    this.hud?.dispose();
    detachNonLabelGraphics(this.world.entityManager.entities);
    this.clear(false);
    this.pools.clear();
    flushSceneQueries(this);
    clearStageFloorGraphicCache();
    clearPauseGuideCardCache();
    clearPerkIconCache();
    clearWeaponHudIconCache();
    clearEnemyGraphicCache();
    clearPlayerGraphicCache();
    clearBulletGraphicCache();
    clearArenaPropGraphicCache();
    clearGrenadeGraphicCache();
    clearPickupGraphicCache();
    clearSpawnTelegraphGraphicCache();
    clearVfxGraphicCache();
    FontCache.clearCache();
    clearCachedUiFonts();
    this.player = null;
    this.player2 = null;
    this.player2AimOverlay = null;
    this.hud = null;
    this.camera.clearAllStrategies();
    this.camera.pos = vec(ARENA_WIDTH / 2, ARENA_HEIGHT / 2);
  }

  private syncMotionFreeze(force = false): void {
    const shouldFreeze = this.state.isSimulationHalted;
    if (shouldFreeze) {
      if (!this.isMotionFrozen || force) {
        freezeActors(this.world.entityManager.entities, this.frozenMotion);
        this.isMotionFrozen = true;
      }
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
    if (
      this.state.isLobby ||
      this.state.isPaused ||
      this.state.isGameOver ||
      this.state.isChoosingPerk
    ) {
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
    const dtSec = dtMs / 1000;
    for (const entity of this.world.entityManager.entities) {
      if (!isLiveActor(entity)) {
        continue;
      }
      if (entity.vel.x !== 0 || entity.vel.y !== 0) {
        entity.pos.x += entity.vel.x * dtSec;
        entity.pos.y += entity.vel.y * dtSec;
      }
      if (entity.angularVelocity !== 0) {
        entity.rotation += entity.angularVelocity * dtSec;
      }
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
    for (const actor of this.frozenMotion.keys()) {
      if (!isLiveActor(actor)) {
        this.frozenMotion.delete(actor);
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
      if (this.isMotionFrozen) {
        this.syncMotionFreeze(true);
      }
      return enemy;
    }

    const point = isBossArchetype(archetype)
      ? { x: ARENA_WIDTH / 2, y: 120 }
      : pickEdgeSpawnPoint();
    const telegraph = this.pools.spawnTelegraph(archetype, point.x, point.y);
    if (this.isMotionFrozen) {
      this.syncMotionFreeze(true);
    }
    return telegraph;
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
    const pickup = this.pools.spawnPickup(kind, spawnX, spawnY);
    if (this.isMotionFrozen) {
      this.syncMotionFreeze(true);
    }
    return pickup;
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
    const grenade = this.pools.spawnGrenade(spawnX, spawnY, 0, { speed: 0, fuseSec });
    if (this.isMotionFrozen) {
      this.syncMotionFreeze(true);
    }
    return grenade;
  }

  private pickFallbackBindingExcluding(other: InputBinding | null): InputBinding {
    const connected = this.context.input.getConnectedGamepadIndices?.() ?? [];
    for (const idx of connected) {
      if (other?.kind !== "gamepad" || other.index !== idx) {
        return { kind: "gamepad", index: idx };
      }
    }
    return { kind: "gamepad", index: other?.kind === "gamepad" && other.index === 0 ? 1 : 0 };
  }

  private pickFallbackP2Binding(): InputBinding {
    return this.pickFallbackBindingExcluding(this.state.playerBindings[0]);
  }

  private syncPlayerCountFromBindings(): void {
    this.state.playerCount = this.state.joinedPlayerCount === 2 ? 2 : 1;
  }

  private spawnPlayer2Entity(x: number, y: number, binding: InputBinding): void {
    this.despawnPlayer2Entity();
    this.player2 = createPlayerEntity({ slot: 1, binding, x, y });
    const p2Weapon = this.player2.get(WeaponComponent);
    p2Weapon.fireCooldownSec = 0.2;
    // Match P1's unlocked weapons when toggled on mid-match
    const p1Weapon = this.player?.get(WeaponComponent);
    if (p1Weapon) {
      for (const id of p1Weapon.unlockedWeapons) {
        p2Weapon.unlockWeapon(id);
      }
    }
    this.add(this.player2);
    this.player2AimOverlay = createAimOverlayEntity(this.player2, this.state);
    this.add(this.player2AimOverlay);
  }

  private despawnPlayer2Entity(): void {
    if (this.player2 && !this.player2.isKilled) {
      this.player2.kill();
    }
    if (this.player2AimOverlay && !this.player2AimOverlay.isKilled) {
      this.player2AimOverlay.kill();
    }
    this.player2 = null;
    this.player2AimOverlay = null;
  }

  private assignPlayerBinding(player: Actor, binding: InputBinding): void {
    const playerComp = player.get(PlayerComponent);
    playerComp.binding = binding;
    playerComp.aimMode = binding.kind === "gamepad" ? "gamepad" : "mouse";
    playerComp.lastPointerX = null;
    playerComp.lastPointerY = null;
    playerComp.hasPointerMoved = false;
  }

  private setCoopEnabled(enabled: boolean, explicitP2Binding?: InputBinding): void {
    if (enabled) {
      const p1Binding = this.state.playerBindings[0] ?? { kind: "keyboard-mouse" as const };
      this.state.playerBindings[0] = p1Binding;
      const binding =
        explicitP2Binding ?? this.state.playerBindings[1] ?? this.pickFallbackP2Binding();
      this.state.playerBindings[1] = binding;
      this.state.playerCount = 2;
      if (this.player) {
        this.assignPlayerBinding(this.player, p1Binding);
      }
      if (!this.state.isLobby && !this.player2) {
        const px = this.player
          ? Math.min(ARENA_WIDTH - ARENA_MARGIN - 40, this.player.pos.x + 84)
          : ARENA_WIDTH / 2 + 56;
        const py = this.player ? this.player.pos.y : ARENA_HEIGHT / 2;
        this.spawnPlayer2Entity(px, py, binding);
      } else if (this.player2) {
        this.assignPlayerBinding(this.player2, binding);
      }
    } else {
      this.state.playerBindings[1] = null;
      this.state.playerCount = 1;
      this.despawnPlayer2Entity();
      if (!this.state.isGameOver && this.player && !this.player.isKilled) {
        const p1Comp = this.player.get(PlayerComponent);
        if (p1Comp.isDowned) {
          const p1Health = this.player.get(HealthComponent);
          const p1Weapon = this.player.get(WeaponComponent);
          p1Comp.lifeState = "alive";
          p1Comp.reviveProgressSec = 0;
          if (p1Health.hp <= 0) {
            p1Health.hp = Math.max(1, Math.round(p1Health.maxHp * 0.4));
          }
          p1Health.invulnerableTimerSec = 1.5;
          if (p1Comp.currentGraphicName !== p1Weapon.weaponId) {
            p1Comp.currentGraphicName = p1Weapon.weaponId;
            this.player.graphics.use(p1Weapon.weaponId);
          }
        }
      }
      if (this.state.isChoosingPerk) {
        this.state.perkLockedByPlayer[1] = true;
        this.pendingPerkChoices[1] = null;
        this.state.p2PerkChoices = [];
        if (this.state.perkLockedByPlayer[0]) {
          this.finalizePerkSelections();
        }
      }
    }
  }

  private startFromLobby(): void {
    if (!this.state.isLobby || this.state.joinedPlayerCount === 0) {
      return;
    }
    // If P1 dropped out and only P2 stayed ready, promote P2 into P1 for a clean 1P start
    if (this.state.playerBindings[0] === null && this.state.playerBindings[1] !== null) {
      this.state.playerBindings = [this.state.playerBindings[1], null];
    }
    const p1Binding: InputBinding = this.state.playerBindings[0] ?? { kind: "keyboard-mouse" };
    this.state.playerBindings[0] = p1Binding;
    this.state.playerCount = this.state.playerBindings[1] !== null ? 2 : 1;

    this.state.isLobby = false;
    this.state.inputConsumedThisFrame = true;

    if (this.player) {
      this.assignPlayerBinding(this.player, p1Binding);
      this.player.get(WeaponComponent).fireCooldownSec = 0.2;
    }

    if (this.state.playerCount === 2) {
      const p2Binding = this.state.playerBindings[1] ?? this.pickFallbackP2Binding();
      this.state.playerBindings[1] = p2Binding;
      if (this.player) {
        this.player.pos.setTo(ARENA_WIDTH / 2 - 56, ARENA_HEIGHT / 2);
      }
      this.spawnPlayer2Entity(ARENA_WIDTH / 2 + 56, ARENA_HEIGHT / 2, p2Binding);
    } else {
      this.despawnPlayer2Entity();
      if (this.player) {
        this.player.pos.setTo(ARENA_WIDTH / 2, ARENA_HEIGHT / 2);
      }
    }

    this.syncMotionFreeze();
    this.syncCanvasCursor();
    this.syncAudioPlayback();
  }

  private downPlayer(slot: PlayerSlot): void {
    const target = this.getPlayerBySlot(slot);
    if (!target || target.isKilled) {
      return;
    }
    const health = target.get(HealthComponent);
    health.hp = 0;
    handlePlayerDamaged({
      scene: this,
      state: this.state,
      audio: this.audio,
      input: this.context.input,
      pools: this.pools,
      playerHealth: health,
      player: target,
      allPlayers: this.getActivePlayers(),
    });
  }

  private triggerGameOver(deterministic = false): void {
    for (const p of this.getActivePlayers()) {
      p.get(HealthComponent).hp = 0;
    }
    this.state.persistRecord();
    this.state.isLobby = false;
    this.state.isPaused = false;
    this.state.isChoosingPerk = false;
    this.state.isGameOver = true;
    this.state.gameOverInputLockoutSec = deterministic ? 0 : GAME_OVER_LOCKOUT_SEC;
    this.syncCanvasCursor();
    this.syncMotionFreeze();
  }

  private openPerkPicker(deterministic = false): void {
    if (this.state.isLobby || this.state.isGameOver || this.state.isChoosingPerk) {
      return;
    }
    const rng = deterministic ? () => 0 : Math.random;
    const p1Choices = rollEncorePerkChoices(this.state.ownedPerks, 3, rng);
    const p2Choices =
      this.state.playerCount === 2 ? rollEncorePerkChoices(this.state.p2OwnedPerks, 3, rng) : [];
    if (p1Choices.length === 0 && p2Choices.length === 0) {
      return;
    }
    this.state.perkChoices = p1Choices;
    this.state.selectedPerkIndex = Math.max(0, Math.floor((p1Choices.length - 1) / 2));
    this.state.p2PerkChoices = p2Choices;
    this.state.p2SelectedPerkIndex = Math.max(0, Math.floor((p2Choices.length - 1) / 2));
    this.state.perkLockedByPlayer = [
      p1Choices.length === 0,
      this.state.playerCount === 1 || p2Choices.length === 0,
    ];
    this.pendingPerkChoices = [null, null];
    this.state.perkSelectLockoutSec = deterministic ? 0 : PERK_SELECT_LOCKOUT_SEC;
    this.state.isChoosingPerk = true;
    this.state.isPaused = false;
    this.syncCanvasCursor();
    this.syncMotionFreeze();
  }

  private setPerkEnabled(perkId: EncorePerkId, enabled: boolean, slot: PlayerSlot = 0): void {
    const ownedSet = this.state.getOwnedPerks(slot);
    const alreadyOwned = ownedSet.has(perkId);
    if (alreadyOwned === enabled) {
      return;
    }

    const player = this.getPlayerBySlot(slot);
    const health = player?.get(HealthComponent);
    const weapon = player?.get(WeaponComponent);

    if (enabled) {
      ownedSet.add(perkId);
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
      ownedSet.delete(perkId);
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

  private setAllPerksEnabled(enabled: boolean, slot: PlayerSlot = 0): void {
    for (const perk of ENCORE_PERKS) {
      this.setPerkEnabled(perk.id, enabled, slot);
    }
  }

  private applySelectedPerk(index: number, slot: PlayerSlot = 0): void {
    if (!this.state.isChoosingPerk || this.state.perkSelectLockoutSec > 0) {
      return;
    }
    if (this.state.perkLockedByPlayer[slot]) {
      return;
    }
    const choices = slot === 1 ? this.state.p2PerkChoices : this.state.perkChoices;
    const choice: EncorePerkDefinition | undefined = choices[index];
    if (!choice) {
      return;
    }

    if (slot === 1) {
      this.state.p2SelectedPerkIndex = index;
    } else {
      this.state.selectedPerkIndex = index;
    }
    this.state.perkLockedByPlayer[slot] = true;
    this.pendingPerkChoices[slot] = choice;
    this.context.uiSounds?.playConfirm();

    // Wait for both players to lock in when in 2P mode
    if (
      !this.state.perkLockedByPlayer[0] ||
      (this.state.playerCount === 2 && !this.state.perkLockedByPlayer[1])
    ) {
      return;
    }

    this.finalizePerkSelections();
  }

  private finalizePerkSelections(): void {
    this.state.isChoosingPerk = false;
    this.state.perkSelectLockoutSec = 0;
    this.state.perkChoices = [];
    this.state.p2PerkChoices = [];
    this.state.perkLockedByPlayer = [false, false];
    this.state.inputConsumedThisFrame = true;
    this.syncCanvasCursor();

    let appliedAny = false;
    for (const playerSlot of [0, 1] as const) {
      const picked = this.pendingPerkChoices[playerSlot];
      if (!picked) {
        continue;
      }
      appliedAny = true;
      this.setPerkEnabled(picked.id, true, playerSlot);
      const targetPlayer = this.getPlayerBySlot(playerSlot);
      if (targetPlayer) {
        this.add(
          createPerkFloatingTextEntity(
            targetPlayer.pos.x,
            targetPlayer.pos.y - 34,
            picked.id,
            picked.title,
            picked.accentHex,
            22,
            1.2,
          ),
        );
      }
    }
    this.pendingPerkChoices = [null, null];
    if (appliedAny) {
      this.audio.playReloadPerfect();
    }
    this.syncMotionFreeze();
  }

  private setPaused(paused: boolean): void {
    if (
      this.state.isPaused === paused ||
      this.state.isLobby ||
      this.state.isChoosingPerk ||
      this.state.isGameOver
    ) {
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
    if (this.state.bossMaxHp > 0 && this.enemyQuery) {
      for (const entity of this.enemyQuery.entities) {
        if (isLiveActor(entity)) {
          const comp = entity.get(EnemyComponent);
          if (isBossArchetype(comp.archetype)) {
            bossPos = entity.pos;
            break;
          }
        }
      }
    }
    const targetPlayer = this.getPrimaryAlivePlayer();
    this.spotlightTargetsScratch.playerPos = targetPlayer ? targetPlayer.pos : undefined;
    this.spotlightTargetsScratch.bossPos = bossPos;
    return this.spotlightTargetsScratch;
  }

  private getPlayerHpRatio(): number {
    const active = this.getActivePlayers();
    if (active.length === 0) {
      return 1;
    }
    let lowestRatio = 1;
    let foundAlive = false;
    for (const p of active) {
      if (!isPlayerAlive(p)) {
        continue;
      }
      foundAlive = true;
      const health = p.get(HealthComponent);
      const ratio = health.maxHp > 0 ? health.hp / health.maxHp : 0;
      if (ratio < lowestRatio) {
        lowestRatio = ratio;
      }
    }
    return foundAlive ? lowestRatio : 0;
  }

  private ensureStaticStageAndHud(): void {
    if (this.hud) {
      return;
    }

    // Arena floor (zero-bitmap direct draw + cached speaker sprites) + reactive stage overlay + telegraphs + vignette
    this.add(createStageFloorEntity());
    this.add(createStageOverlayEntity(this.state, () => this.getStageSpotlightTargets()));
    this.add(createTelegraphOverlayEntity(this.world));
    this.add(createDamageVignetteEntity(this.state, () => this.getPlayerHpRatio()));

    // Solid 4x12 Amp Pillars persist across match retries
    this.ampPillars.length = 0;
    for (const pos of AMP_PILLAR_POSITIONS) {
      const pillar = createAmpPillarEntity(pos.x, pos.y);
      this.ampPillars.push(pillar);
      this.add(pillar);
    }

    this.hud = new ArenaHud(this, {
      onPrimaryAction: () => {
        if (this.state.isGameOver && this.state.gameOverInputLockoutSec > 0) {
          return;
        }
        if (this.state.isGameOver) {
          this.context.uiSounds?.playConfirm();
          this.resetMatch({ enterLobby: false, preserveCoop: true });
          this.syncAudioPlayback();
        } else if (this.state.isPaused) {
          this.context.uiSounds?.playConfirm();
          this.setPaused(false);
        }
      },
      onReturnToLauncher: () => {
        if (this.state.isGameOver && this.state.gameOverInputLockoutSec > 0) {
          return;
        }
        this.context.returnToLauncher();
      },
      onSelectPerk: (idx, slot) => {
        this.applySelectedPerk(idx, slot ?? 0);
      },
      onHoverPerk: (idx, slot) => {
        if (!this.state.isChoosingPerk) {
          return;
        }
        const playerSlot: PlayerSlot = slot ?? 0;
        if (this.state.perkLockedByPlayer[playerSlot]) {
          return;
        }
        if (playerSlot === 1) {
          if (
            idx >= 0 &&
            idx < this.state.p2PerkChoices.length &&
            idx !== this.state.p2SelectedPerkIndex
          ) {
            this.state.p2SelectedPerkIndex = idx;
            this.context.uiSounds?.playMove();
          }
        } else if (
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
      onToggleLobbySlot: (slot) => {
        if (!this.state.isLobby) {
          return;
        }
        if (this.state.playerBindings[slot] !== null) {
          this.state.playerBindings[slot] = null;
          this.syncPlayerCountFromBindings();
          this.context.uiSounds?.playBack();
        } else {
          const otherSlot: PlayerSlot = slot === 0 ? 1 : 0;
          const otherBinding = this.state.playerBindings[otherSlot];
          if (otherBinding?.kind !== "keyboard-mouse") {
            this.state.playerBindings[slot] = { kind: "keyboard-mouse" };
          } else {
            const connected = this.context.input.getConnectedGamepadIndices?.() ?? [];
            const freeIdx = connected[0];
            if (freeIdx === undefined) {
              return;
            }
            this.state.playerBindings[slot] = { kind: "gamepad", index: freeIdx };
          }
          this.syncPlayerCountFromBindings();
          this.context.uiSounds?.playConfirm();
        }
      },
      onStartFromLobby: () => {
        if (this.state.isLobby && this.state.joinedPlayerCount >= 1) {
          this.context.uiSounds?.playConfirm();
          this.startFromLobby();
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

  private resetMatch(
    options: { readonly enterLobby?: boolean; readonly preserveCoop?: boolean } = {},
  ): void {
    const enterLobby = options.enterLobby === true;
    const preserveCoop = !enterLobby && options.preserveCoop === true;
    const wasDebugPanelPaused = this.state.isDebugPanelPaused;
    this.ensureStaticStageAndHud();
    this.clearTransientActors();
    this.player2 = null;
    this.player2AimOverlay = null;
    this.pendingPerkChoices = [null, null];
    this.frozenMotion.clear();
    this.isMotionFrozen = false;
    this.wasGameOverHandled = false;
    this.wasGamepadConnected = this.context.input.getSnapshot().gamepadConnected;
    this.prevConnectedGamepads.clear();
    for (const idx of this.context.input.getConnectedGamepadIndices?.() ?? []) {
      this.prevConnectedGamepads.add(idx);
    }
    this.state.reset({ preserveCoop });
    this.state.isDebugPanelPaused = wasDebugPanelPaused;
    this.state.inputConsumedThisFrame = true;

    for (const pillar of this.ampPillars) {
      if (pillar.isKilled || !pillar.has(ArenaPropComponent)) continue;
      const propComp = pillar.get(ArenaPropComponent);
      propComp.overchargeCooldownSec = 0;
      propComp.overchargeGlowTimerSec = 0;
      propComp.currentGraphicName = "default";
      pillar.graphics.use("default");
    }

    if (enterLobby) {
      const lastBinding: InputBinding = this.context.input.getLastActiveBinding?.() ?? {
        kind: "keyboard-mouse",
      };
      this.state.playerBindings = [lastBinding, null];
      this.state.playerCount = 1;
      this.state.isLobby = true;
      this.suppressInitialLobbyConfirm = this.context.input.getSnapshot().justPressed.confirm;
    } else {
      this.suppressInitialLobbyConfirm = false;
    }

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

    const isCoopMatch = !enterLobby && this.state.playerCount === 2;
    const p1Binding: InputBinding = this.state.playerBindings[0] ?? { kind: "keyboard-mouse" };
    this.player = createPlayerEntity({
      slot: 0,
      binding: p1Binding,
      x: isCoopMatch ? ARENA_WIDTH / 2 - 56 : ARENA_WIDTH / 2,
      y: ARENA_HEIGHT / 2,
    });
    // Brief grace cooldown so clicking the launcher card doesn't fire a stray shot on frame 1
    this.player.get(WeaponComponent).fireCooldownSec = 0.2;
    this.add(this.player);
    this.add(createAimOverlayEntity(this.player, this.state));

    if (isCoopMatch) {
      const p2Binding = this.state.playerBindings[1] ?? this.pickFallbackP2Binding();
      this.state.playerBindings[1] = p2Binding;
      this.spawnPlayer2Entity(ARENA_WIDTH / 2 + 56, ARENA_HEIGHT / 2, p2Binding);
    }

    this.syncMotionFreeze();
    this.syncCanvasCursor();
  }

  private toggleLobbyDevice(binding: InputBinding): void {
    const slot0 = this.state.playerBindings[0];
    const slot1 = this.state.playerBindings[1];

    if (bindingsEqual(slot0, binding)) {
      this.state.playerBindings[0] = null;
      this.syncPlayerCountFromBindings();
      this.context.uiSounds?.playBack();
      return;
    }
    if (bindingsEqual(slot1, binding)) {
      this.state.playerBindings[1] = null;
      this.syncPlayerCountFromBindings();
      this.context.uiSounds?.playBack();
      return;
    }
    if (slot0 === null) {
      this.state.playerBindings[0] = binding;
      this.syncPlayerCountFromBindings();
      this.context.uiSounds?.playConfirm();
    } else if (slot1 === null) {
      this.state.playerBindings[1] = binding;
      this.syncPlayerCountFromBindings();
      this.context.uiSounds?.playConfirm();
    }
  }

  private handleLobbyInput(): void {
    const input = this.context.input;
    const combinedSnap = input.getSnapshot();
    const skipConfirmThisFrame = this.suppressInitialLobbyConfirm;
    this.suppressInitialLobbyConfirm = false;

    // Fallback path for minimal single-channel mock InputReaders in tests
    if (!input.getChannelSnapshot) {
      if (combinedSnap.justPressed.pause && !combinedSnap.justPressed.cancel) {
        if (this.state.joinedPlayerCount >= 1) {
          this.context.uiSounds?.playConfirm();
          this.startFromLobby();
        } else {
          this.context.returnToLauncher();
        }
      } else if (combinedSnap.justPressed.cancel) {
        this.context.returnToLauncher();
      } else if (!skipConfirmThisFrame && combinedSnap.justPressed.confirm) {
        const defaultBinding = this.state.playerBindings[0] ?? { kind: "keyboard-mouse" as const };
        this.toggleLobbyDevice(defaultBinding);
      }
      return;
    }

    const candidates: InputBinding[] = [];
    const connectedIndices = input.getConnectedGamepadIndices?.() ?? [];
    for (const padIndex of connectedIndices) {
      candidates.push({ kind: "gamepad", index: padIndex });
    }
    candidates.push({ kind: "keyboard-mouse" });

    // 1. Gamepad Menu / Start (pause without cancel) on any joined device launches immediately
    if (this.state.joinedPlayerCount >= 1) {
      for (const slotBinding of this.state.playerBindings) {
        if (!slotBinding) continue;
        const snap = input.getChannelSnapshot(slotBinding);
        if (snap.justPressed.pause && !snap.justPressed.cancel) {
          this.context.uiSounds?.playConfirm();
          this.startFromLobby();
          return;
        }
      }
    }

    // 2. Confirm: A on gamepad toggles join/leave; Enter/Space on already-joined keyboard starts
    if (!skipConfirmThisFrame) {
      for (const binding of candidates) {
        const snap = input.getChannelSnapshot(binding);
        if (!snap.justPressed.confirm) {
          continue;
        }
        if (
          binding.kind === "keyboard-mouse" &&
          (bindingsEqual(this.state.playerBindings[0], binding) ||
            bindingsEqual(this.state.playerBindings[1], binding))
        ) {
          this.context.uiSounds?.playConfirm();
          this.startFromLobby();
          return;
        }
        this.toggleLobbyDevice(binding);
      }
    }

    // 3. B / Backspace / Escape (cancel) returns to the Launcher
    for (const binding of candidates) {
      const snap = input.getChannelSnapshot(binding);
      if (snap.justPressed.cancel) {
        this.context.returnToLauncher();
        return;
      }
    }
  }

  private handlePerkPickerInput(elapsedMs: number): void {
    if (this.state.perkSelectLockoutSec > 0) {
      this.state.perkSelectLockoutSec = Math.max(
        0,
        this.state.perkSelectLockoutSec - elapsedMs / 1000,
      );
    }
    const canNavigate =
      this.state.perkSelectLockoutSec <= Math.max(0, PERK_SELECT_LOCKOUT_SEC - 0.3);
    const input = this.context.input;

    if (this.state.playerCount === 2 && input.getChannelSnapshot) {
      // Player 1 independent row navigation & lock-in
      const p1Binding = this.state.playerBindings[0];
      if (!this.state.perkLockedByPlayer[0] && this.state.perkChoices.length > 0 && p1Binding) {
        const p1Snap = input.getChannelSnapshot(p1Binding);
        const count = this.state.perkChoices.length;
        if (canNavigate && p1Snap.justPressed.left) {
          const next = (this.state.selectedPerkIndex + count - 1) % count;
          if (next !== this.state.selectedPerkIndex) {
            this.state.selectedPerkIndex = next;
            this.context.uiSounds?.playMove();
          }
        } else if (canNavigate && p1Snap.justPressed.right) {
          const next = (this.state.selectedPerkIndex + 1) % count;
          if (next !== this.state.selectedPerkIndex) {
            this.state.selectedPerkIndex = next;
            this.context.uiSounds?.playMove();
          }
        } else if (this.state.perkSelectLockoutSec <= 0 && p1Snap.justPressed.confirm) {
          this.applySelectedPerk(this.state.selectedPerkIndex, 0);
        }
      }

      // Player 2 independent row navigation & lock-in
      const p2Binding = this.state.playerBindings[1];
      if (
        this.state.isChoosingPerk &&
        !this.state.perkLockedByPlayer[1] &&
        this.state.p2PerkChoices.length > 0 &&
        p2Binding
      ) {
        const p2Snap = input.getChannelSnapshot(p2Binding);
        const count = this.state.p2PerkChoices.length;
        if (canNavigate && p2Snap.justPressed.left) {
          const next = (this.state.p2SelectedPerkIndex + count - 1) % count;
          if (next !== this.state.p2SelectedPerkIndex) {
            this.state.p2SelectedPerkIndex = next;
            this.context.uiSounds?.playMove();
          }
        } else if (canNavigate && p2Snap.justPressed.right) {
          const next = (this.state.p2SelectedPerkIndex + 1) % count;
          if (next !== this.state.p2SelectedPerkIndex) {
            this.state.p2SelectedPerkIndex = next;
            this.context.uiSounds?.playMove();
          }
        } else if (this.state.perkSelectLockoutSec <= 0 && p2Snap.justPressed.confirm) {
          this.applySelectedPerk(this.state.p2SelectedPerkIndex, 1);
        }
      }
      return;
    }

    // 1P mode: combined input
    const snapshot = input.getSnapshot();
    const count = Math.max(1, this.state.perkChoices.length);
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
      this.applySelectedPerk(this.state.selectedPerkIndex, 0);
    }
  }

  override onPreUpdate(_engine: Engine, elapsedMs: number): void {
    const snapshot = this.context.input.getSnapshot();

    // Auto-pause if ANY bound Xbox controller disconnects mid-match (P1 or P2 dead battery)
    // and prune disconnected gamepads from join lobby slots immediately
    const connectedIndices = this.context.input.getConnectedGamepadIndices?.();
    let boundPadDisconnected = false;
    if (connectedIndices) {
      if (this.state.isLobby) {
        let removedLobbyPad = false;
        for (const slot of [0, 1] as const) {
          const binding = this.state.playerBindings[slot];
          if (binding?.kind === "gamepad" && !connectedIndices.includes(binding.index)) {
            this.state.playerBindings[slot] = null;
            removedLobbyPad = true;
          }
        }
        if (removedLobbyPad) {
          this.syncPlayerCountFromBindings();
        }
      }
      for (const binding of this.state.playerBindings) {
        if (
          binding?.kind === "gamepad" &&
          this.prevConnectedGamepads.has(binding.index) &&
          !connectedIndices.includes(binding.index)
        ) {
          boundPadDisconnected = true;
          break;
        }
      }
      this.prevConnectedGamepads.clear();
      for (const idx of connectedIndices) {
        this.prevConnectedGamepads.add(idx);
      }
    }
    const anyPadDisconnected =
      boundPadDisconnected || (this.wasGamepadConnected && !snapshot.gamepadConnected);
    if (
      anyPadDisconnected &&
      !this.state.isLobby &&
      !this.state.isPaused &&
      !this.state.isGameOver &&
      !this.state.isChoosingPerk &&
      !this.state.isSimFrozen &&
      !this.state.isDebugPanelPaused
    ) {
      this.setPaused(true);
    }
    this.wasGamepadConnected = snapshot.gamepadConnected;

    // Safety invariant: if ALL active players reached 0 HP from any source, enter Game Over
    if (!this.state.isLobby && !this.state.isGameOver) {
      const activePlayers = this.getActivePlayers();
      if (activePlayers.length > 0 && activePlayers.every((p) => p.get(HealthComponent).isDead)) {
        this.triggerGameOver(false);
      }
    }

    // Micro-hitstop & damage vignette decay (only when actively playing)
    if (
      !this.state.isLobby &&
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

    if (this.state.isLobby) {
      this.handleLobbyInput();
    } else if (this.state.isGameOver) {
      if (!this.wasGameOverHandled) {
        this.wasGameOverHandled = true;
        this.state.selectedOverlayButtonIndex = 0;
        this.syncCanvasCursor();
        this.audio.stop();
      }
      if (this.state.gameOverInputLockoutSec > 0) {
        this.state.gameOverInputLockoutSec = Math.max(
          0,
          this.state.gameOverInputLockoutSec - elapsedMs / 1000,
        );
      }
      if (snapshot.justPressed.left || snapshot.justPressed.right) {
        this.state.selectedOverlayButtonIndex = this.state.selectedOverlayButtonIndex === 0 ? 1 : 0;
        this.context.uiSounds?.playMove();
      } else if (this.state.gameOverInputLockoutSec <= 0) {
        if (snapshot.justPressed.confirm) {
          if (this.state.selectedOverlayButtonIndex === 1) {
            this.context.returnToLauncher();
          } else {
            this.context.uiSounds?.playConfirm();
            this.resetMatch({ enterLobby: false, preserveCoop: true });
            this.syncAudioPlayback();
          }
        } else if (snapshot.justPressed.cancel || snapshot.justPressed.pause) {
          this.context.returnToLauncher();
        }
      }
    } else if (this.state.isChoosingPerk) {
      this.handlePerkPickerInput(elapsedMs);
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
      !this.state.isLobby &&
      !this.state.isPaused &&
      !this.state.isGameOver &&
      !this.state.isChoosingPerk &&
      !this.state.isSimFrozen &&
      !this.state.isDebugPanelPaused
    ) {
      const tierUp = this.state.consumeTierUpMultiplier();
      const tierUpTarget = tierUp !== null ? this.getPrimaryAlivePlayer() : null;
      if (tierUp !== null && tierUpTarget) {
        const tierInfo = getComboTierInfo(tierUp);
        this.pools.spawnFloatingText(
          tierUpTarget.pos.x,
          tierUpTarget.pos.y - 38,
          `${String(tierUp)}x ${tierInfo.rank}!`,
          tierInfo.colorHex,
          tierUp >= 6 ? 24 : 21,
          1.05,
        );
        this.pools.spawnShockwaveRing(
          tierUpTarget.pos.x,
          tierUpTarget.pos.y,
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
      const p1Comp = this.player.get(PlayerComponent);
      let coopData: { p1Downed: boolean; p2: HudPlayerSnapshot | null } | undefined;
      if (this.player2 && !this.player2.isKilled) {
        const p2Health = this.player2.get(HealthComponent);
        const p2Weapon = this.player2.get(WeaponComponent);
        const p2Comp = this.player2.get(PlayerComponent);
        this.p2HudSnapshotScratch.hp = p2Health.hp;
        this.p2HudSnapshotScratch.maxHp = p2Health.maxHp;
        this.p2HudSnapshotScratch.weapon = p2Weapon;
        this.p2HudSnapshotScratch.isDowned = p2Comp.isDowned;
        this.coopSyncScratch.p1Downed = p1Comp.isDowned;
        this.coopSyncScratch.p2 = this.p2HudSnapshotScratch as HudPlayerSnapshot;
        coopData = this.coopSyncScratch;
      }
      this.hud.sync(health.hp, health.maxHp, weapon, this.state, elapsedMs / 1000, coopData);
    }
  }
}
