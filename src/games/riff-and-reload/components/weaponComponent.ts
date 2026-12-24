import { Component } from "excalibur";
import {
  ACTIVE_RELOAD_JAM_PENALTY_SEC,
  ACTIVE_RELOAD_SWEET_END,
  ACTIVE_RELOAD_SWEET_START,
  ALL_WEAPON_IDS,
  ARENA_HEIGHT,
  ARENA_WIDTH,
  DASH_COOLDOWN_SEC,
  DASH_DURATION_SEC,
  GAMEPAD_RETICLE_DISTANCE,
  MAX_GRENADES,
  OVERDRIVE_FIRE_RATE_MULT,
  QUICK_HANDS_AUTO_PERFECT_CHANCE,
  QUICK_HANDS_RELOAD_MULT,
  STEADY_HANDS_RECOIL_MULT,
  WEAPON_STATS,
  type WeaponId,
  type WeaponStats,
} from "../config.ts";

export type ActiveReloadResult = "none" | "perfect" | "jam";
export type ReloadTickResult = "none" | "complete" | "perfect";

export class WeaponComponent extends Component {
  aimAngle = 0;
  aimTargetX = ARENA_WIDTH / 2 + GAMEPAD_RETICLE_DISTANCE;
  aimTargetY = ARENA_HEIGHT / 2;
  fireCooldownSec = 0;
  recoil = 0;
  grenades: number;
  maxGrenades: number;

  weaponId: WeaponId = "pistol";
  readonly unlockedWeapons: WeaponId[] = ["pistol"];
  private readonly ammoByWeapon: Record<WeaponId, number>;
  magMultiplier = 1;
  recoilMultiplier = 1;
  reloadDurationMultiplier = 1;
  autoPerfectReloadChance = 0;
  wideReloadWindow = false;

  // Active Reload state
  isReloading = false;
  reloadElapsedSec = 0;
  reloadDurationSec = WEAPON_STATS.pistol.reloadDurationSec;
  reloadJammed = false;
  ampedRoundsRemaining = 0;

  // Stage-Dive / Dash state
  dashTimerSec = 0;
  dashCooldownSec = 0;
  dashCooldownMultiplier = 1;
  dashDirX = 1;
  dashDirY = 0;
  dashAfterimageTimerSec = 0;
  dashDamageHitIds = new Set<number>();

  constructor(startingGrenades = MAX_GRENADES, maxGrenades = MAX_GRENADES) {
    super();
    this.maxGrenades = maxGrenades;
    this.grenades = Math.min(startingGrenades, maxGrenades);
    this.ammoByWeapon = {
      pistol: WEAPON_STATS.pistol.magSize,
      shotgun: WEAPON_STATS.shotgun.magSize,
      smg: WEAPON_STATS.smg.magSize,
      assault_rifle: WEAPON_STATS.assault_rifle.magSize,
      railgun: WEAPON_STATS.railgun.magSize,
    };
  }

  get stats(): WeaponStats {
    return WEAPON_STATS[this.weaponId];
  }

  get currentAmmo(): number {
    return this.ammoByWeapon[this.weaponId];
  }

  set currentAmmo(value: number) {
    this.ammoByWeapon[this.weaponId] = Math.max(0, Math.min(this.maxAmmo, Math.floor(value)));
  }

  get maxAmmo(): number {
    return this.maxAmmoFor(this.weaponId);
  }

  maxAmmoFor(id: WeaponId): number {
    return Math.max(1, Math.round(WEAPON_STATS[id].magSize * this.magMultiplier));
  }

  get reloadProgress(): number {
    if (!this.isReloading || this.reloadDurationSec <= 0) {
      return 0;
    }
    return Math.max(0, Math.min(1, this.reloadElapsedSec / this.reloadDurationSec));
  }

  get reloadSweetStart(): number {
    return this.wideReloadWindow ? ACTIVE_RELOAD_SWEET_START - 0.06 : ACTIVE_RELOAD_SWEET_START;
  }

  get reloadSweetEnd(): number {
    return this.wideReloadWindow ? ACTIVE_RELOAD_SWEET_END + 0.08 : ACTIVE_RELOAD_SWEET_END;
  }

  get isAmped(): boolean {
    return this.ampedRoundsRemaining > 0;
  }

  get isDashing(): boolean {
    return this.dashTimerSec > 0;
  }

  get canDash(): boolean {
    return this.dashCooldownSec <= 0 && this.dashTimerSec <= 0;
  }

  get dashReadyRatio(): number {
    if (this.dashCooldownSec <= 0) {
      return 1;
    }
    const total = DASH_COOLDOWN_SEC * this.dashCooldownMultiplier;
    return Math.max(0, Math.min(1, 1 - this.dashCooldownSec / Math.max(0.05, total)));
  }

  canFire(): boolean {
    return !this.isReloading && this.fireCooldownSec <= 0 && this.currentAmmo > 0;
  }

  computeShotAngle(rng: () => number = Math.random, pelletSpreadOverride?: number): number {
    const baseSpread = pelletSpreadOverride ?? this.stats.baseSpreadRad;
    const recoilSpread = this.recoil * this.stats.maxRecoilSpreadRad;
    const totalSpread = baseSpread + recoilSpread;
    if (totalSpread <= 0) {
      return this.aimAngle;
    }
    return this.aimAngle + (rng() * 2 - 1) * totalSpread;
  }

  consumeShot(isOverdrive = false): boolean {
    const usedAmped = this.ampedRoundsRemaining > 0;
    if (usedAmped) {
      this.ampedRoundsRemaining -= 1;
    }
    const rateDivisor = isOverdrive ? OVERDRIVE_FIRE_RATE_MULT : 1;
    this.fireCooldownSec = this.stats.fireCooldownSec / rateDivisor;
    this.recoil = Math.min(1, this.recoil + this.stats.recoilPerShot * this.recoilMultiplier);
    this.ammoByWeapon[this.weaponId] = Math.max(0, this.ammoByWeapon[this.weaponId] - 1);
    return usedAmped;
  }

  startReload(): boolean {
    if (this.isReloading || this.currentAmmo >= this.maxAmmo) {
      return false;
    }
    this.isReloading = true;
    this.reloadElapsedSec = 0;
    this.reloadDurationSec = this.stats.reloadDurationSec * this.reloadDurationMultiplier;
    this.reloadJammed = false;
    this.ampedRoundsRemaining = 0;
    return true;
  }

  attemptActiveReload(rng: () => number = Math.random): ActiveReloadResult {
    if (!this.isReloading || this.reloadJammed) {
      return "none";
    }
    const progress = this.reloadProgress;
    const inSweetSpot = progress >= this.reloadSweetStart && progress <= this.reloadSweetEnd;
    const autoPerfect =
      !inSweetSpot && this.autoPerfectReloadChance > 0 && rng() < this.autoPerfectReloadChance;
    if (inSweetSpot || autoPerfect) {
      // Perfect Power-Chord Reload!
      this.isReloading = false;
      this.reloadElapsedSec = 0;
      this.reloadJammed = false;
      this.ammoByWeapon[this.weaponId] = this.maxAmmo;
      this.ampedRoundsRemaining = this.maxAmmo;
      this.fireCooldownSec = 0;
      return "perfect";
    }
    // Missed sweet spot: slight jam penalty
    this.reloadJammed = true;
    this.reloadDurationSec += ACTIVE_RELOAD_JAM_PENALTY_SEC;
    return "jam";
  }

  unlockWeapon(id: WeaponId): boolean {
    if (this.unlockedWeapons.includes(id)) {
      this.ammoByWeapon[id] = this.maxAmmoFor(id);
      return false;
    }
    this.unlockedWeapons.push(id);
    this.ammoByWeapon[id] = this.maxAmmoFor(id);
    return true;
  }

  setWeapon(id: WeaponId): void {
    if (!this.unlockedWeapons.includes(id)) {
      this.unlockedWeapons.push(id);
    }
    if (this.weaponId === id) {
      return;
    }
    this.weaponId = id;
    this.isReloading = false;
    this.reloadElapsedSec = 0;
    this.reloadJammed = false;
    this.ampedRoundsRemaining = 0;
    this.recoil = 0;
    this.fireCooldownSec = Math.min(this.fireCooldownSec, 0.12);
  }

  cycleWeapon(delta = 1): WeaponId {
    if (this.unlockedWeapons.length <= 1) {
      return this.weaponId;
    }
    const len = this.unlockedWeapons.length;
    const currentIdx = this.unlockedWeapons.indexOf(this.weaponId);
    const nextIdx = (((currentIdx + delta) % len) + len) % len;
    const nextId = this.unlockedWeapons[nextIdx] ?? "pistol";
    this.setWeapon(nextId);
    return nextId;
  }

  selectPreferredWeapon(preferredOrder: readonly WeaponId[]): WeaponId | null {
    for (const id of preferredOrder) {
      if (this.unlockedWeapons.includes(id)) {
        if (this.weaponId === id) {
          return null;
        }
        this.setWeapon(id);
        return id;
      }
    }
    return null;
  }

  unlockNextLockedWeapon(): WeaponId | null {
    for (const id of ALL_WEAPON_IDS) {
      if (!this.unlockedWeapons.includes(id)) {
        this.unlockWeapon(id);
        return id;
      }
    }
    return null;
  }

  setExtendedMagPerk(enabled: boolean): void {
    this.magMultiplier = enabled ? 1.35 : 1;
    this.wideReloadWindow = enabled;
    if (enabled) {
      this.isReloading = false;
      this.reloadElapsedSec = 0;
      this.reloadJammed = false;
    }
    for (const id of ALL_WEAPON_IDS) {
      const cap = this.maxAmmoFor(id);
      this.ammoByWeapon[id] = enabled ? cap : Math.min(this.ammoByWeapon[id], cap);
    }
  }

  refillAmpedMagazine(): void {
    this.isReloading = false;
    this.reloadElapsedSec = 0;
    this.reloadJammed = false;
    this.ammoByWeapon[this.weaponId] = this.maxAmmo;
    this.ampedRoundsRemaining = this.maxAmmo;
  }

  applySteadyHandsPerk(): void {
    this.setSteadyHandsPerk(true);
  }

  setSteadyHandsPerk(enabled: boolean): void {
    this.recoilMultiplier = enabled ? STEADY_HANDS_RECOIL_MULT : 1;
  }

  setQuickHandsPerk(enabled: boolean): void {
    this.reloadDurationMultiplier = enabled ? QUICK_HANDS_RELOAD_MULT : 1;
    this.autoPerfectReloadChance = enabled ? QUICK_HANDS_AUTO_PERFECT_CHANCE : 0;
    if (this.isReloading) {
      const progress = this.reloadProgress;
      this.reloadDurationSec =
        this.stats.reloadDurationSec * this.reloadDurationMultiplier +
        (this.reloadJammed ? ACTIVE_RELOAD_JAM_PENALTY_SEC : 0);
      this.reloadElapsedSec = progress * this.reloadDurationSec;
    }
  }

  startDash(dirX: number, dirY: number): boolean {
    if (!this.canDash) {
      return false;
    }
    const mag = Math.hypot(dirX, dirY);
    if (mag > 0.05) {
      this.dashDirX = dirX / mag;
      this.dashDirY = dirY / mag;
    } else {
      this.dashDirX = Math.cos(this.aimAngle);
      this.dashDirY = Math.sin(this.aimAngle);
    }
    this.dashTimerSec = DASH_DURATION_SEC;
    this.dashCooldownSec = DASH_COOLDOWN_SEC * this.dashCooldownMultiplier;
    this.dashAfterimageTimerSec = 0;
    this.dashDamageHitIds.clear();
    return true;
  }

  canThrowGrenade(): boolean {
    return this.grenades > 0;
  }

  consumeGrenade(): boolean {
    if (this.grenades <= 0) {
      return false;
    }
    this.grenades -= 1;
    return true;
  }

  addGrenade(amount = 1): boolean {
    if (this.grenades >= this.maxGrenades || amount <= 0) {
      return false;
    }
    this.grenades = Math.min(this.maxGrenades, this.grenades + amount);
    return true;
  }

  /**
   * Advances cooldowns, recoil recovery, dash, and active reload.
   * Returns "complete" on a normal reload finish, "perfect" when Quick Hands auto-perfects,
   * or "none" otherwise.
   */
  tick(dtSec: number, rng: () => number = Math.random): ReloadTickResult {
    if (this.fireCooldownSec > 0) {
      this.fireCooldownSec = Math.max(0, this.fireCooldownSec - dtSec);
    }
    if (this.recoil > 0) {
      this.recoil = Math.max(0, this.recoil - this.stats.recoilRecoveryPerSec * dtSec);
    }
    if (this.dashTimerSec > 0) {
      this.dashTimerSec = Math.max(0, this.dashTimerSec - dtSec);
    }
    if (this.dashCooldownSec > 0) {
      this.dashCooldownSec = Math.max(0, this.dashCooldownSec - dtSec);
    }
    if (this.isReloading) {
      this.reloadElapsedSec += dtSec;
      if (this.reloadElapsedSec >= this.reloadDurationSec) {
        const autoPerfect =
          !this.reloadJammed &&
          this.autoPerfectReloadChance > 0 &&
          rng() < this.autoPerfectReloadChance;
        this.isReloading = false;
        this.reloadElapsedSec = 0;
        this.reloadJammed = false;
        this.ammoByWeapon[this.weaponId] = this.maxAmmo;
        if (autoPerfect) {
          this.ampedRoundsRemaining = this.maxAmmo;
          this.fireCooldownSec = 0;
          return "perfect";
        }
        this.ampedRoundsRemaining = 0;
        return "complete";
      }
    }
    return "none";
  }
}
