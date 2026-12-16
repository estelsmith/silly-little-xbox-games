import { vec, type Actor } from "excalibur";
import type { GameDebugHandle } from "../../../shared/debug.ts";
import { EnemyComponent } from "../components/enemyComponent.ts";
import { HealthComponent } from "../components/healthComponent.ts";
import { PlayerComponent, type PlayerSlot } from "../components/playerComponent.ts";
import { isLiveActor } from "../../../shared/poolable.ts";
import { WeaponComponent } from "../components/weaponComponent.ts";
import {
  ALL_WEAPON_IDS,
  COMBO_DECAY_SEC,
  MAX_GRENADES,
  PLAYER_MAX_HP,
  type EnemyArchetype,
  type WeaponId,
} from "../config.ts";
import type { MatchState, PickupKind, WaveMutatorId } from "../state/matchState.ts";
import { ENCORE_PERKS, type EncorePerkId } from "../state/perks.ts";

export interface RiffDebugSceneBridge {
  readonly state: MatchState;
  getPlayer(): Actor | null;
  getPlayers(): readonly Actor[];
  getActors(): readonly Actor[];
  startFromLobby(): void;
  setCoopEnabled(enabled: boolean): void;
  downPlayer(slot: PlayerSlot): void;
  setSimFrozen(frozen: boolean): void;
  setDebugPanelPaused(paused: boolean): void;
  stepSimulationFrame(dtMs?: number): void;
  jumpToWave(wave: number): void;
  startMutatorWave(mutatorId: WaveMutatorId): void;
  spawnDebugEnemy(archetype: EnemyArchetype, x?: number, y?: number): Actor;
  spawnDebugPickup(kind: PickupKind, x?: number, y?: number): Actor;
  spawnDebugGrenade(x?: number, y?: number, fuseSec?: number): Actor;
  clearEnemiesAndBullets(): void;
  setPaused(paused: boolean): void;
  openPerkPicker(): void;
  setPerkEnabled(perkId: EncorePerkId, enabled: boolean, slot?: PlayerSlot): void;
  setAllPerksEnabled(enabled: boolean, slot?: PlayerSlot): void;
  triggerGameOver(): void;
  restartMatch(): void;
}

const VALID_ARCHETYPES: readonly EnemyArchetype[] = [
  "rusher",
  "shooter",
  "spreader",
  "brute",
  "pyro",
  "shielded",
  "boss",
  "pyro_rig",
];

const VALID_PICKUP_KINDS: readonly PickupKind[] = ["health", "grenade", "weapon"];
const VALID_MUTATORS: readonly WaveMutatorId[] = ["mosh_pit", "pyro_show", "double_time"];

export function createRiffDebugHandle(bridge: RiffDebugSceneBridge): GameDebugHandle {
  return {
    gameId: "riff-and-reload",
    title: "Riff & Reload",
    onPanelOpenChange: (open) => {
      bridge.setDebugPanelPaused(open);
    },
    getState: () => {
      const players = bridge.getPlayers();
      const player = players[0] ?? bridge.getPlayer();
      const player2 = players[1] ?? null;
      const health = player?.get(HealthComponent);
      const weapon = player?.get(WeaponComponent);
      const p1Comp = player?.has(PlayerComponent) ? player.get(PlayerComponent) : undefined;
      const p2Health = player2?.get(HealthComponent);
      const p2Weapon = player2?.get(WeaponComponent);
      const p2Comp = player2?.has(PlayerComponent) ? player2.get(PlayerComponent) : undefined;
      const enemyCount = bridge
        .getActors()
        .filter((a) => isLiveActor(a) && a.has(EnemyComponent)).length;
      return {
        isLobby: bridge.state.isLobby,
        playerCount: bridge.state.playerCount,
        wave: bridge.state.wave,
        score: bridge.state.score,
        bestScore: bridge.state.bestScore,
        combo: bridge.state.combo,
        comboMultiplier: bridge.state.comboMultiplier,
        hp: health?.hp ?? 0,
        maxHp: health?.maxHp ?? PLAYER_MAX_HP,
        weapon: weapon?.weaponId ?? "pistol",
        ammo: weapon?.currentAmmo ?? 0,
        isReloading: weapon?.isReloading ?? false,
        reloadProgress: weapon ? Number(weapon.reloadProgress.toFixed(2)) : 0,
        aimTargetX: weapon ? Math.round(weapon.aimTargetX) : 0,
        aimTargetY: weapon ? Math.round(weapon.aimTargetY) : 0,
        grenades: weapon?.grenades ?? 0,
        recoil: weapon ? Number(weapon.recoil.toFixed(2)) : 0,
        p1Downed: p1Comp?.isDowned ?? false,
        p2Downed: p2Comp?.isDowned ?? false,
        p2Hp: p2Health?.hp ?? 0,
        p2Weapon: p2Weapon?.weaponId ?? null,
        p2OwnedPerks: Array.from(bridge.state.p2OwnedPerks),
        p2PerkChoices: bridge.state.p2PerkChoices.map((p) => p.id),
        perkLockedByPlayer: [...bridge.state.perkLockedByPlayer],
        intensity: Number(bridge.state.intensity.toFixed(2)),
        overdriveCharge: Number(bridge.state.getOverdriveCharge(0).toFixed(2)),
        p2OverdriveCharge: Number(bridge.state.getOverdriveCharge(1).toFixed(2)),
        beatStreak: bridge.state.beatStreak,
        totalKills: bridge.state.totalKills,
        perfectReloads: bridge.state.perfectReloads,
        activeMutator: bridge.state.activeMutator?.id ?? null,
        bossName: bridge.state.bossMaxHp > 0 ? bridge.state.bossName : null,
        bossEnraged: bridge.state.bossEnraged,
        enemyCount,
        isPaused: bridge.state.isPaused,
        isChoosingPerk: bridge.state.isChoosingPerk,
        isGameOver: bridge.state.isGameOver,
        isSimFrozen: bridge.state.isSimFrozen,
        isDebugPanelPaused: bridge.state.isDebugPanelPaused,
        isGodMode: bridge.state.isGodMode,
        ownedPerks: Array.from(bridge.state.ownedPerks),
        perkChoices: bridge.state.perkChoices.map((p) => p.id),
      };
    },
    controls: [
      {
        kind: "toggle",
        id: "coopMode",
        label: "2-Player Local Co-op",
        get: () => bridge.state.playerCount === 2,
        set: (value) => {
          bridge.setCoopEnabled(value);
        },
      },
      {
        kind: "action",
        id: "startFromLobby",
        label: "Start Show (Skip Lobby)",
        run: () => {
          bridge.startFromLobby();
        },
      },
      {
        kind: "toggle",
        id: "freezeSim",
        label: "Freeze Simulation (no Pause UI)",
        get: () => bridge.state.isSimFrozen,
        set: (value) => {
          bridge.setSimFrozen(value);
        },
      },
      {
        kind: "action",
        id: "stepFrame",
        label: "Step 1 Frame (16ms)",
        run: () => {
          bridge.stepSimulationFrame(16);
        },
      },
      {
        kind: "toggle",
        id: "godMode",
        label: "God Mode (Invincible)",
        get: () => bridge.state.isGodMode,
        set: (value) => {
          bridge.state.isGodMode = value;
        },
      },
      {
        kind: "number",
        id: "hp",
        label: "Player HP",
        min: 0,
        max: 200,
        step: 5,
        presets: [100, 50, 15, 1],
        get: () => bridge.getPlayer()?.get(HealthComponent).hp ?? 0,
        set: (value) => {
          const player = bridge.getPlayer();
          const health = player?.get(HealthComponent);
          if (health) {
            health.hp = value;
            if (value <= 0) {
              bridge.triggerGameOver();
            } else {
              const playerComp = player?.get(PlayerComponent);
              if (playerComp?.isDowned) {
                playerComp.lifeState = "alive";
                playerComp.reviveProgressSec = 0;
                const weapon = player?.get(WeaponComponent);
                if (weapon && playerComp.currentGraphicName !== weapon.weaponId) {
                  playerComp.currentGraphicName = weapon.weaponId;
                  player?.graphics.use(weapon.weaponId);
                }
              }
            }
          }
        },
      },
      {
        kind: "number",
        id: "grenades",
        label: "Grenades",
        min: 0,
        max: MAX_GRENADES + 1,
        step: 1,
        presets: [0, 1, 2, 3],
        get: () => bridge.getPlayer()?.get(WeaponComponent).grenades ?? 0,
        set: (value) => {
          const weapon = bridge.getPlayer()?.get(WeaponComponent);
          if (weapon) {
            weapon.grenades = Math.round(value);
          }
        },
      },
      {
        kind: "number",
        id: "recoil",
        label: "Recoil Bloom",
        min: 0,
        max: 1,
        step: 0.1,
        presets: [0, 0.5, 1],
        get: () => Number((bridge.getPlayer()?.get(WeaponComponent).recoil ?? 0).toFixed(2)),
        set: (value) => {
          const weapon = bridge.getPlayer()?.get(WeaponComponent);
          if (weapon) {
            weapon.recoil = value;
          }
        },
      },
      {
        kind: "number",
        id: "intensity",
        label: "Metal Intensity",
        min: 0,
        max: 1,
        step: 0.1,
        presets: [0, 0.5, 0.9],
        get: () => Number(bridge.state.intensity.toFixed(2)),
        set: (value) => {
          bridge.state.intensity = Math.max(0, Math.min(1, value));
        },
      },
      {
        kind: "number",
        id: "combo",
        label: "Combo Streak",
        min: 0,
        max: 30,
        step: 1,
        presets: [0, 3, 6, 10, 16, 24],
        get: () => bridge.state.combo,
        set: (value) => {
          const safe = Math.max(0, Math.round(value));
          bridge.state.combo = safe;
          bridge.state.comboTimerSec = safe > 0 ? COMBO_DECAY_SEC : 0;
        },
      },
      {
        kind: "number",
        id: "wave",
        label: "Jump to Wave",
        min: 1,
        max: 99,
        step: 1,
        presets: [1, 2, 3, 4, 5, 10],
        get: () => Math.max(1, bridge.state.wave),
        set: (value) => {
          bridge.jumpToWave(value);
        },
      },
      {
        kind: "action",
        id: "unlockAllWeapons",
        label: "Unlock All Weapons",
        run: () => {
          for (const p of bridge.getPlayers()) {
            const weapon = p.get(WeaponComponent);
            for (const id of ALL_WEAPON_IDS) {
              weapon.unlockWeapon(id);
            }
          }
        },
      },
      {
        kind: "action",
        id: "fillAmpBlast",
        label: "Fill Amp Blast + Overdrive",
        run: () => {
          bridge.state.overdriveChargeByPlayer[0] = 1;
          if (bridge.state.playerCount === 2) {
            bridge.state.overdriveChargeByPlayer[1] = 1;
          }
          bridge.state.intensity = 0.95;
        },
      },
      {
        kind: "action",
        id: "openPerkPicker",
        label: "Open Encore Perk Picker",
        run: () => {
          bridge.openPerkPicker();
        },
      },
      {
        kind: "checklist",
        id: "perks",
        label: "Encore Perks",
        selectAllLabel: "Give All Perks",
        clearAllLabel: "Clear",
        selectAll: () => {
          bridge.setAllPerksEnabled(true);
        },
        clearAll: () => {
          bridge.setAllPerksEnabled(false);
        },
        items: ENCORE_PERKS.map((perk) => ({
          id: `perk:${perk.id}`,
          label: perk.title,
          get: () => bridge.state.ownedPerks.has(perk.id),
          set: (enabled: boolean) => {
            bridge.setPerkEnabled(perk.id, enabled);
          },
        })),
      },
      {
        kind: "action",
        id: "spawnRusher",
        label: "Spawn Rusher",
        run: () => {
          bridge.spawnDebugEnemy("rusher");
        },
      },
      {
        kind: "action",
        id: "spawnShooter",
        label: "Spawn Shooter",
        run: () => {
          bridge.spawnDebugEnemy("shooter");
        },
      },
      {
        kind: "action",
        id: "spawnSpreader",
        label: "Spawn Spreader",
        run: () => {
          bridge.spawnDebugEnemy("spreader");
        },
      },
      {
        kind: "action",
        id: "spawnBrute",
        label: "Spawn Brute",
        run: () => {
          bridge.spawnDebugEnemy("brute");
        },
      },
      {
        kind: "action",
        id: "spawnPyro",
        label: "Spawn Pyro Bomber",
        run: () => {
          bridge.spawnDebugEnemy("pyro");
        },
      },
      {
        kind: "action",
        id: "spawnShielded",
        label: "Spawn Shielded Roadie",
        run: () => {
          bridge.spawnDebugEnemy("shielded");
        },
      },
      {
        kind: "action",
        id: "spawnBoss",
        label: "Spawn Amp Golem Boss",
        run: () => {
          bridge.spawnDebugEnemy("boss");
        },
      },
      {
        kind: "action",
        id: "spawnPyroRig",
        label: "Spawn Pyro Rig Boss",
        run: () => {
          bridge.spawnDebugEnemy("pyro_rig");
        },
      },
      {
        kind: "action",
        id: "startMoshPit",
        label: "Start Mosh Pit Round",
        run: () => {
          bridge.startMutatorWave("mosh_pit");
        },
      },
      {
        kind: "action",
        id: "startPyroShow",
        label: "Start Pyro Show Round",
        run: () => {
          bridge.startMutatorWave("pyro_show");
        },
      },
      {
        kind: "action",
        id: "startDoubleTime",
        label: "Start Double Time Round",
        run: () => {
          bridge.startMutatorWave("double_time");
        },
      },
      {
        kind: "action",
        id: "clearEnemies",
        label: "Clear Enemies & Bullets",
        run: () => {
          bridge.clearEnemiesAndBullets();
        },
      },
      {
        kind: "action",
        id: "togglePause",
        label: "Toggle Pause Screen",
        run: () => {
          if (!bridge.state.isGameOver) {
            bridge.setPaused(!bridge.state.isPaused);
          }
        },
      },
      {
        kind: "action",
        id: "triggerGameOver",
        label: "Trigger Game Over",
        run: () => {
          bridge.triggerGameOver();
        },
      },
      {
        kind: "action",
        id: "resetMatch",
        label: "Reset Match",
        run: () => {
          bridge.restartMatch();
        },
      },
    ],
    actions: {
      spawnEnemy: (archetype: unknown, x?: unknown, y?: unknown) => {
        const kind = VALID_ARCHETYPES.includes(archetype as EnemyArchetype)
          ? (archetype as EnemyArchetype)
          : "rusher";
        bridge.spawnDebugEnemy(
          kind,
          typeof x === "number" ? x : undefined,
          typeof y === "number" ? y : undefined,
        );
      },
      setWeapon: (weaponId: unknown) => {
        const weapon = bridge.getPlayer()?.get(WeaponComponent);
        if (weapon && ALL_WEAPON_IDS.includes(weaponId as WeaponId)) {
          weapon.setWeapon(weaponId as WeaponId);
        }
      },
      setPlayerPos: (x: unknown, y: unknown) => {
        const player = bridge.getPlayer();
        if (player && typeof x === "number" && typeof y === "number") {
          player.pos = vec(x, y);
        }
      },
      setAimTarget: (x: unknown, y: unknown) => {
        const player = bridge.getPlayer();
        if (player && typeof x === "number" && typeof y === "number") {
          const weapon = player.get(WeaponComponent);
          weapon.aimTargetX = x;
          weapon.aimTargetY = y;
          weapon.aimAngle = Math.atan2(y - player.pos.y, x - player.pos.x);
          player.rotation = weapon.aimAngle;
        }
      },
      spawnPickup: (kind: unknown, x?: unknown, y?: unknown) => {
        const safeKind = VALID_PICKUP_KINDS.includes(kind as PickupKind)
          ? (kind as PickupKind)
          : "grenade";
        bridge.spawnDebugPickup(
          safeKind,
          typeof x === "number" ? x : undefined,
          typeof y === "number" ? y : undefined,
        );
      },
      spawnGrenade: (x?: unknown, y?: unknown, fuseSec?: unknown) => {
        bridge.spawnDebugGrenade(
          typeof x === "number" ? x : undefined,
          typeof y === "number" ? y : undefined,
          typeof fuseSec === "number" ? fuseSec : undefined,
        );
      },
      setReloadProgress: (progress: unknown) => {
        const weapon = bridge.getPlayer()?.get(WeaponComponent);
        if (!weapon || typeof progress !== "number") {
          return;
        }
        if (progress < 0) {
          weapon.isReloading = false;
          weapon.reloadElapsedSec = 0;
          weapon.reloadJammed = false;
          return;
        }
        if (!weapon.isReloading) {
          if (weapon.currentAmmo >= weapon.maxAmmo) {
            weapon.consumeShot(false);
          }
          weapon.startReload();
        }
        const clamped = Math.max(0, Math.min(0.99, progress));
        weapon.reloadElapsedSec = weapon.reloadDurationSec * clamped;
        weapon.reloadJammed = false;
      },
      setBeatPhase: (phase: unknown) => {
        if (typeof phase === "number") {
          bridge.state.beatPhase = Math.max(0, Math.min(1, phase));
        }
      },
      giveAllPerks: (slot?: unknown) => {
        bridge.setAllPerksEnabled(true, slot === 1 ? 1 : 0);
      },
      setPerk: (perkId: unknown, enabled: unknown, slot?: unknown) => {
        if (typeof enabled === "boolean" && ENCORE_PERKS.some((perk) => perk.id === perkId)) {
          bridge.setPerkEnabled(perkId as EncorePerkId, enabled, slot === 1 ? 1 : 0);
        }
      },
      startMutator: (mutatorId: unknown) => {
        if (VALID_MUTATORS.includes(mutatorId as WaveMutatorId)) {
          bridge.startMutatorWave(mutatorId as WaveMutatorId);
        }
      },
      startMatch: () => {
        bridge.startFromLobby();
      },
      setCoopEnabled: (enabled: unknown) => {
        bridge.setCoopEnabled(Boolean(enabled));
      },
      downPlayer: (slot?: unknown) => {
        bridge.downPlayer(slot === 1 ? 1 : 0);
      },
      setP2Pos: (x: unknown, y: unknown) => {
        const p2 = bridge.getPlayers()[1];
        if (p2 && typeof x === "number" && typeof y === "number") {
          p2.pos = vec(x, y);
        }
      },
      setP2AimTarget: (x: unknown, y: unknown) => {
        const p2 = bridge.getPlayers()[1];
        if (p2 && typeof x === "number" && typeof y === "number") {
          const weapon = p2.get(WeaponComponent);
          weapon.aimTargetX = x;
          weapon.aimTargetY = y;
          weapon.aimAngle = Math.atan2(y - p2.pos.y, x - p2.pos.x);
          p2.rotation = weapon.aimAngle;
        }
      },
      setP2Weapon: (weaponId: unknown) => {
        const p2 = bridge.getPlayers()[1];
        const weapon = p2?.get(WeaponComponent);
        if (weapon && ALL_WEAPON_IDS.includes(weaponId as WeaponId)) {
          weapon.unlockWeapon(weaponId as WeaponId);
          weapon.setWeapon(weaponId as WeaponId);
        }
      },
    },
  };
}
