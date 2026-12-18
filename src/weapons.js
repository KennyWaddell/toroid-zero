/**
 * Sistema de armas: Cuchillo (Finisher), Deagle, AK-47 (Auto/Ráfaga x3), Escopeta,
 * Sniper, RPG, Granadas cocinables (G), cajas eléctricas y trazadoras/casquillos.
 */

import { DESTRUCTIBLE_WALL, ELECTRIC_BOX, MAP_MASK, getCell, toroidalDelta, toroidalDistSq, wrapCoord } from './map.js';
import { BASE_FOV_TAN, getFlyerHoverOffset } from './renderer.js';
import { t } from './i18n.js';

export const SLOT_ORDER = ['knife', 'deagle', 'ak47', 'shotgun', 'sniper', 'rpg'];
const MAX_GRENADES = 4;
const MAX_ROCKETS = 4;

export class WeaponSystem {
  constructor() {
    this.grenadesPool = Array.from({ length: MAX_GRENADES }, () => ({
      active: false,
      type: 'frag',
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      timer: 0,
    }));
    this.rocketsPool = Array.from({ length: MAX_ROCKETS }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      ttl: 0,
    }));
    this.reset();
  }

  reset() {
    this.current = 'deagle';
    this.akFireMode = 'auto'; // 'auto' | 'burst'
    this.burstQueue = 0;
    this.burstStepTimer = 0;
    this.heavySlash = false;

    this.unlocked = {
      knife: true,
      deagle: true,
      ak47: false,
      shotgun: false,
      sniper: false,
      rpg: false,
    };
    this.inventory = {
      deagle: { mag: 7, maxMag: 7, reserve: 28 },
      ak47: { mag: 30, maxMag: 30, reserve: 90 },
      shotgun: { mag: 6, maxMag: 6, reserve: 24 },
      sniper: { mag: 5, maxMag: 5, reserve: 20 },
      rpg: { mag: 1, maxMag: 1, reserve: 6 },
    };

    this.chestDmgMul = 1.0;
    this.headDmgMul = 1.0;
    this.damageMul = 1.0;
    this.reloadSpeedMul = 1.0;
    this.explosionRadiusMul = 1.0;
    this.bonusPenetration = 0;
    this.grenades = 2;
    this.grenadeType = 'frag'; // 'frag' | 'emp'
    this.isCookingGrenade = false;
    this.cookTimer = 0;
    this.cookTickTimer = 0;

    this.cooldown = 0;
    this.reloadTimer = 0;
    this.reloadDuration = 0;
    this.isReloading = false;
    this.activeReloadAttempted = false;
    this.activeReloadStatus = 'none';
    this.activeReloadBonus = false;
    this.activeBonusMul = 1.25;
    this.bloom = 0;
    this.recoilMul = 1.0;
    this.ammoDropMul = 1.0;
    this.hardcoreMode = false;
    this.recoilOffset = 0;
    this.slashProgress = 0;
    this.burstHeat = 0;

    for (let i = 0; i < MAX_GRENADES; i++) this.grenadesPool[i].active = false;
    for (let i = 0; i < MAX_ROCKETS; i++) this.rocketsPool[i].active = false;
  }

  getActiveAmmo() {
    return this.inventory[this.current] || null;
  }

  isAutomatic() {
    return this.current === 'ak47' && this.akFireMode === 'auto';
  }

  toggleAkMode() {
    this.akFireMode = this.akFireMode === 'auto' ? 'burst' : 'auto';
    return this.akFireMode;
  }

  toggleGrenadeType() {
    this.grenadeType = this.grenadeType === 'frag' ? 'emp' : 'frag';
    return this.grenadeType;
  }

  applyMagUpgrade() {
    const keys = Object.keys(this.inventory);
    for (let i = 0; i < keys.length; i++) {
      const item = this.inventory[keys[i]];
      const add = Math.max(1, Math.round(item.maxMag * 0.5));
      item.maxMag += add;
      item.mag += add;
      item.reserve += add * 2;
    }
  }

  unlockWeapon(name) {
    if (this.unlocked[name]) return false;
    this.unlocked[name] = true;
    return true;
  }

  switchWeapon(slot) {
    const name = SLOT_ORDER[slot - 1];
    if (!name || !this.unlocked[name] || name === this.current) return;
    if (this.isReloading) {
      this.isReloading = false;
      this.reloadTimer = 0;
    }
    this.burstQueue = 0;
    this.current = name;
    this.burstHeat = 0;
  }

  cycleWeapon(dir) {
    const curIdx = SLOT_ORDER.indexOf(this.current);
    for (let step = 1; step <= SLOT_ORDER.length; step++) {
      const nextIdx = (curIdx + dir * step + SLOT_ORDER.length) % SLOT_ORDER.length;
      const name = SLOT_ORDER[nextIdx];
      if (this.unlocked[name]) {
        this.switchWeapon(nextIdx + 1);
        return;
      }
    }
  }

  addAmmoFromPickup(isCrate, customAmount = 0) {
    const inv = this.inventory;
    const target = this.current === 'knife' ? 'deagle' : this.current;
    const mul = (customAmount > 0 ? 1 : isCrate ? 2 : 1) * this.ammoDropMul;

    if (target === 'ak47') {
      const n = Math.max(1, Math.round(customAmount > 0 ? customAmount * 3 : 20 * mul));
      inv.ak47.reserve += n;
      return t('ammoAk', { n });
    }
    if (target === 'shotgun') {
      const n = Math.max(1, Math.round(customAmount > 0 ? Math.max(2, customAmount) : 4 * mul));
      inv.shotgun.reserve += n;
      return t('ammoShotgun', { n });
    }
    if (target === 'sniper') {
      const n = Math.max(1, Math.round(customAmount > 0 ? Math.max(2, customAmount) : 5 * mul));
      inv.sniper.reserve += n;
      return t('ammoSniper', { n });
    }
    if (target === 'rpg') {
      const n = Math.max(1, Math.round(customAmount > 0 ? 1 : 1 * mul));
      inv.rpg.reserve += n;
      return t('ammoRpg', { n });
    }
    const n = Math.max(1, Math.round(customAmount > 0 ? customAmount : 7 * mul));
    inv.deagle.reserve += n;
    if (!customAmount) {
      if (this.unlocked.ak47) inv.ak47.reserve += Math.max(1, Math.round(10 * mul));
      if (this.unlocked.shotgun) inv.shotgun.reserve += Math.max(1, Math.round(2 * mul));
      if (this.unlocked.sniper) inv.sniper.reserve += Math.max(1, Math.round(2 * mul));
    }
    return t('ammoDeagle', { n });
  }

  tryActiveReload(audio) {
    if (!this.isReloading || this.activeReloadAttempted || this.reloadDuration <= 0) return null;
    const progress = 1 - (this.reloadTimer / this.reloadDuration);
    if (progress < 0.15) return null;
    this.activeReloadAttempted = true;
    if (progress >= 0.56 && progress <= 0.78) {
      this.reloadTimer *= 0.70;
      this.activeReloadStatus = 'success';
      this.activeReloadBonus = true;
      audio.playUnlock();
      return 'success';
    }
    this.reloadTimer += 0.35;
    this.reloadDuration += 0.35;
    this.activeReloadStatus = 'fail';
    audio.playEmpty();
    return 'fail';
  }

  startReload(audio) {
    if (this.current === 'knife') return null;
    if (this.isReloading) {
      return this.tryActiveReload(audio);
    }
    const ammo = this.getActiveAmmo();
    if (!ammo || ammo.mag >= ammo.maxMag || ammo.reserve <= 0) return null;

    this.burstQueue = 0;
    this.isReloading = true;
    const base =
      this.current === 'ak47'
        ? 2.15
        : this.current === 'rpg'
          ? 2.0
          : this.current === 'sniper'
            ? 1.75
            : this.current === 'shotgun'
              ? 1.45
              : 0.75;
    const rawTimer = ammo.mag > 0 ? base * 0.72 : base;
    this.reloadTimer = Math.max(0.35, rawTimer / this.reloadSpeedMul);
    this.reloadDuration = this.reloadTimer;
    this.activeReloadAttempted = false;
    this.activeReloadStatus = 'none';
    audio.playReload();
    return 'started';
  }

  startCookGrenade(audio) {
    if (this.grenades <= 0 || this.isCookingGrenade) return false;
    this.isCookingGrenade = true;
    this.cookTimer = 1.45;
    this.cookTickTimer = 0.35;
    audio.playCookTick();
    return true;
  }

  releaseCookedGrenade(player, audio) {
    if (!this.isCookingGrenade) return false;
    this.isCookingGrenade = false;
    return this.throwGrenade(player, audio, Math.max(0.12, this.cookTimer));
  }

  throwGrenade(player, audio, fuseSec = 1.3) {
    if (this.grenades <= 0) return false;
    for (let i = 0; i < MAX_GRENADES; i++) {
      const g = this.grenadesPool[i];
      if (!g.active) {
        this.grenades--;
        g.active = true;
        g.type = this.grenadeType;
        g.x = wrapCoord(player.x + Math.cos(player.angle) * 0.35);
        g.y = wrapCoord(player.y + Math.sin(player.angle) * 0.35);
        g.vx = Math.cos(player.angle) * 8.2;
        g.vy = Math.sin(player.angle) * 8.2;
        g.timer = fuseSec;
        audio.playGrenadeThrow();
        return true;
      }
    }
    return false;
  }

  launchRocket(player, audio) {
    for (let i = 0; i < MAX_ROCKETS; i++) {
      const r = this.rocketsPool[i];
      if (!r.active) {
        r.active = true;
        r.x = wrapCoord(player.x + Math.cos(player.angle) * 0.4);
        r.y = wrapCoord(player.y + Math.sin(player.angle) * 0.4);
        r.vx = Math.cos(player.angle) * 13.5;
        r.vy = Math.sin(player.angle) * 13.5;
        r.ttl = 2.2;
        audio.playRpgLaunch();
        return true;
      }
    }
    return false;
  }

  update(dt, grid, enemies, props, player, renderer, audio, onKillCallback, onExplosionSelfDamage, onWallBreach, onFireResult, onElectricStun, onBurstShot) {
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.recoilOffset > 0) this.recoilOffset = Math.max(0, this.recoilOffset - dt * 6);
    if (this.slashProgress > 0) this.slashProgress = Math.max(0, this.slashProgress - dt * 4.5);
    if (this.burstHeat > 0) this.burstHeat = Math.max(0, this.burstHeat - dt * 2.5);
    if (this.bloom > 0) this.bloom = Math.max(0, this.bloom - dt * 1.9);

    // Ráfaga de 3 tiros para AK-47
    if (this.burstQueue > 0 && this.current === 'ak47' && !this.isReloading) {
      this.burstStepTimer -= dt;
      if (this.burstStepTimer <= 0) {
        this.burstQueue--;
        this.burstStepTimer = 0.065;
        const ammo = this.getActiveAmmo();
        if (ammo && ammo.mag > 0) {
          ammo.mag--;
          if (onBurstShot) onBurstShot();
          this.recoilOffset = 1;
          renderer.triggerMuzzleFlash(2);
          renderer.spawnTracer((Math.random() - 0.5) * 0.08);
          renderer.spawnShellCasing();
          player.addRecoil((player.ads ? 0.010 : 0.017) * this.recoilMul, 0.045 * this.recoilMul);
          this.bloom = Math.min(1, this.bloom + 0.19 * this.recoilMul);
          audio.playAkShot();
          const spread = (player.ads ? 0.005 : 0.014) + this.bloom * (player.ads ? 0.022 : 0.044);
          const res = this.resolveHitscanRay(
            player, grid, enemies, props, renderer, audio, onKillCallback, onExplosionSelfDamage, onWallBreach,
            spread, 22, 1.3, 1.0, 0, false, 1 + this.bonusPenetration, onElectricStun
          );
          if (res && onFireResult) onFireResult(res);
        } else {
          this.burstQueue = 0;
        }
      }
    }

    // Cocinando granada
    let explosionScore = 0;
    let explosionKills = 0;

    if (this.isCookingGrenade) {
      this.cookTimer -= dt;
      this.cookTickTimer -= dt;
      if (this.cookTickTimer <= 0) {
        this.cookTickTimer = 0.35;
        audio.playCookTick();
      }
      if (this.cookTimer <= 0) {
        this.isCookingGrenade = false;
        this.grenades = Math.max(0, this.grenades - 1);
        const res = this.grenadeType === 'emp'
          ? this.detonateEmp(player.x, player.y, grid, enemies, renderer, audio, onKillCallback)
          : this.explodeAt(
              player.x, player.y, 3.8, 185, grid, enemies, player, renderer, audio, onKillCallback, onExplosionSelfDamage, onWallBreach
            );
        explosionScore += res.points;
        explosionKills += res.kills;
      }
    }

    if (this.isReloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        const ammo = this.getActiveAmmo();
        if (ammo) {
          const needed = ammo.maxMag - ammo.mag;
          const take = Math.min(needed, ammo.reserve);
          ammo.mag += take;
          ammo.reserve -= take;
        }
        this.isReloading = false;
        this.activeReloadStatus = 'none';
      }
    }

    // Granadas lanzadas
    for (let i = 0; i < MAX_GRENADES; i++) {
      const g = this.grenadesPool[i];
      if (!g.active) continue;

      const nx = wrapCoord(g.x + g.vx * dt);
      if (getCell(grid, Math.floor(nx), Math.floor(g.y)) > 0) g.vx = -g.vx * 0.5;
      else g.x = nx;

      const ny = wrapCoord(g.y + g.vy * dt);
      if (getCell(grid, Math.floor(g.x), Math.floor(ny)) > 0) g.vy = -g.vy * 0.5;
      else g.y = ny;

      g.vx *= Math.max(0, 1 - dt * 2.4);
      g.vy *= Math.max(0, 1 - dt * 2.4);

      g.timer -= dt;
      if (g.timer <= 0) {
        g.active = false;
        const res = g.type === 'emp'
          ? this.detonateEmp(g.x, g.y, grid, enemies, renderer, audio, onKillCallback)
          : this.explodeAt(
              g.x, g.y, 3.8, 185, grid, enemies, player, renderer, audio, onKillCallback, onExplosionSelfDamage, onWallBreach
            );
        explosionScore += res.points;
        explosionKills += res.kills;
      }
    }

    // Cohetes RPG
    for (let i = 0; i < MAX_ROCKETS; i++) {
      const r = this.rocketsPool[i];
      if (!r.active) continue;

      r.x = wrapCoord(r.x + r.vx * dt);
      r.y = wrapCoord(r.y + r.vy * dt);
      r.ttl -= dt;

      let hit = r.ttl <= 0 || getCell(grid, Math.floor(r.x), Math.floor(r.y)) > 0;
      if (!hit) {
        for (let eIdx = 0; eIdx < enemies.length; eIdx++) {
          const e = enemies[eIdx];
          if (!e.active || e.state === 'dead') continue;
          if (toroidalDistSq(r.x, r.y, e.x, e.y) < 0.32) {
            hit = true;
            break;
          }
        }
      }

      if (hit) {
        r.active = false;
        const res = this.explodeAt(
          r.x, r.y, 4.4, 240, grid, enemies, player, renderer, audio, onKillCallback, onExplosionSelfDamage, onWallBreach
        );
        explosionScore += res.points;
        explosionKills += res.kills;
      }
    }

    return explosionScore > 0 || explosionKills > 0 ? { points: explosionScore, kills: explosionKills } : null;
  }

  explodeAt(ex, ey, radius, maxDmg, grid, enemies, player, renderer, audio, onKillCallback, onExplosionSelfDamage, onWallBreach) {
    radius *= this.explosionRadiusMul;
    renderer.triggerExplosion(ex, ey, radius);
    renderer.triggerMuzzleFlash(5);
    renderer.triggerShake(0.32);
    renderer.spawnSparks(0xff2288ff, 12);
    audio.playExplosion();

    const cellR = Math.ceil(radius);
    const cx0 = Math.floor(ex);
    const cy0 = Math.floor(ey);
    let breached = false;
    for (let dy = -cellR; dy <= cellR; dy++) {
      for (let dx = -cellR; dx <= cellR; dx++) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const wx = (cx0 + dx) & MAP_MASK;
        const wy = (cy0 + dy) & MAP_MASK;
        const idx = (wy << 6) | wx;
        if (grid[idx] === DESTRUCTIBLE_WALL) {
          grid[idx] = 0;
          breached = true;
        }
      }
    }
    if (breached && onWallBreach) onWallBreach();

    const rSq = radius * radius;
    let points = 0;
    let kills = 0;

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.active || e.state === 'dead') continue;
      const dx = toroidalDelta(ex, e.x);
      const dy = toroidalDelta(ey, e.y);
      const dSq = dx * dx + dy * dy;
      if (dSq > rSq) continue;

      const dist = Math.sqrt(dSq) || 0.1;
      const falloff = 1 - dist / radius;
      const dmg = Math.round(maxDmg * this.damageMul * falloff);
      const killed = e.takeDamage(dmg, dx / dist, dy / dist, 5.5 * falloff, 'chest');
      points += 40;
      if (killed) {
        points += 90;
        kills++;
        onKillCallback(e, 'chest');
      } else if (dist > radius * 0.22) {
        e.burnTimer = Math.max(e.burnTimer || 0, 3.0 + Math.random() * 2.0);
        e.burnTickTimer = 0.25;
      }
    }

    const pDistSq = toroidalDistSq(ex, ey, player.x, player.y);
    if (pDistSq < 2.25) {
      onExplosionSelfDamage(18);
    }

    return { points, kills };
  }

  detonateEmp(ex, ey, grid, enemies, renderer, audio, onKillCallback) {
    const radius = 5.0 * this.explosionRadiusMul;
    renderer.triggerMuzzleFlash(4);
    renderer.triggerExplosion(ex, ey, radius, true);
    renderer.spawnSparks(0xfff8cf38, 12);
    audio.playEmpPulse();

    // Detonar cajas eléctricas cercanas
    const cellR = Math.ceil(radius);
    const cx0 = Math.floor(ex);
    const cy0 = Math.floor(ey);
    for (let dy = -cellR; dy <= cellR; dy++) {
      for (let dx = -cellR; dx <= cellR; dx++) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const wx = (cx0 + dx) & MAP_MASK;
        const wy = (cy0 + dy) & MAP_MASK;
        const idx = (wy << 6) | wx;
        if (grid[idx] === ELECTRIC_BOX) grid[idx] = 2;
      }
    }

    const rSq = radius * radius;
    let points = 0;
    let kills = 0;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.active || e.state === 'dead') continue;
      if (toroidalDistSq(ex, ey, e.x, e.y) > rSq) continue;

      e.staggerTimer = Math.max(e.staggerTimer, 3.2);
      e.state = 'staggered';
      e.hitFlashTimer = 0.2;
      const empDmg = e.type === 'shadow' || e.type === 'runner' ? Math.round(55 * this.damageMul) : 15;
      const killed = e.takeDamage(empDmg, 0, 0, 0, 'chest');
      points += 25;
      if (killed) {
        points += 80;
        kills++;
        onKillCallback(e, 'chest');
      }
    }
    return { points, kills };
  }

  fire(player, grid, enemies, props, renderer, audio, onKillCallback, onExplosionSelfDamage, onWallBreach, onElectricStun, isTouch = false, heavyMelee = false) {
    if (this.cooldown > 0 || this.isReloading) return null;

    if (this.current === 'knife') {
      this.cooldown = heavyMelee ? 0.62 : 0.36;
      this.slashProgress = 1;
      this.heavySlash = Boolean(heavyMelee);
      audio.playKnifeSwing();
      return this.resolveMelee(player, enemies, renderer, audio, onKillCallback, heavyMelee);
    }

    const ammo = this.getActiveAmmo();
    if (!ammo || ammo.mag <= 0) {
      this.cooldown = 0.2;
      audio.playEmpty();
      if (ammo && ammo.reserve > 0) this.startReload(audio);
      return null;
    }

    ammo.mag--;
    this.recoilOffset = 1;
    renderer.triggerMuzzleFlash(3);

    const activeMul = this.activeReloadBonus ? this.activeBonusMul : 1.0;
    const activeExact = this.activeReloadBonus;
    this.activeReloadBonus = false;
    const bloomMul = (this.hardcoreMode ? 1.35 : 1.0) * this.recoilMul;

    if (this.current === 'rpg') {
      this.cooldown = 0.85;
      this.recoilOffset = 1.4;
      player.addRecoil(0.058 * this.recoilMul, 0.032 * this.recoilMul, isTouch);
      this.bloom = Math.min(1, this.bloom + 0.65 * bloomMul);
      renderer.triggerShake(0.22);
      this.launchRocket(player, audio);
      return { hit: false };
    }

    if (this.current === 'sniper') {
      const firstShotExact = activeExact || this.bloom < 0.05;
      this.cooldown = 0.95;
      this.recoilOffset = 1.35;
      player.addRecoil((player.ads ? 0.036 : 0.058) * this.recoilMul, 0.038 * this.recoilMul, isTouch);
      this.bloom = Math.min(1, this.bloom + 0.85 * bloomMul);
      renderer.triggerShake(0.16);
      renderer.spawnTracer(0);
      renderer.spawnShellCasing();
      audio.playSniperShot();
      const spread = firstShotExact ? 0 : (player.ads ? 0.002 : 0.038) + this.bloom * 0.045;
      return this.resolveHitscanRay(
        player, grid, enemies, props, renderer, audio, onKillCallback, onExplosionSelfDamage, onWallBreach,
        spread, Math.round(80 * activeMul), 3.6, 1.0, 0, false, 3 + this.bonusPenetration, onElectricStun
      );
    }

    if (this.current === 'deagle') {
      const firstShotExact = activeExact || this.bloom < 0.05;
      this.cooldown = 0.26;
      player.addRecoil((player.ads ? 0.020 : 0.032) * this.recoilMul, 0.022 * this.recoilMul, isTouch);
      this.bloom = Math.min(1, this.bloom + 0.36 * bloomMul);
      renderer.spawnTracer(0);
      renderer.spawnShellCasing();
      audio.playGunshot();
      const spread = firstShotExact ? 0 : (player.ads ? 0.004 : 0.018) + this.bloom * (player.ads ? 0.018 : 0.038);
      return this.resolveHitscanRay(
        player, grid, enemies, props, renderer, audio, onKillCallback, onExplosionSelfDamage, onWallBreach,
        spread, Math.round(42 * activeMul), 2.6, 1.0, 0, false, 1 + this.bonusPenetration, onElectricStun
      );
    }

    if (this.current === 'ak47') {
      if (this.akFireMode === 'burst') {
        this.cooldown = 0.34;
        this.burstQueue = 2;
        this.burstStepTimer = 0.065;
      } else {
        this.cooldown = 0.105;
        this.burstHeat = Math.min(1, this.burstHeat + 0.22);
      }
      player.addRecoil((player.ads ? 0.012 : 0.020) * this.recoilMul, 0.068 * this.recoilMul, isTouch);
      this.bloom = Math.min(1, this.bloom + (this.akFireMode === 'burst' ? 0.16 : 0.24) * bloomMul);
      renderer.spawnTracer((Math.random() - 0.5) * 0.15);
      renderer.spawnShellCasing();
      audio.playAkShot();
      const baseSpread = player.ads ? 0.006 : 0.018;
      const spread = activeExact ? 0 : (this.akFireMode === 'burst' ? baseSpread * 0.6 : baseSpread + this.bloom * (player.ads ? 0.028 : 0.058));
      return this.resolveHitscanRay(
        player, grid, enemies, props, renderer, audio, onKillCallback, onExplosionSelfDamage, onWallBreach,
        spread, Math.round(22 * activeMul), 1.3, 1.0, 0, false, 1 + this.bonusPenetration, onElectricStun
      );
    }

    // Escopeta de combate (7 perdigones)
    this.cooldown = 0.62;
    this.recoilOffset = 1.35;
    player.addRecoil((player.ads ? 0.032 : 0.055) * this.recoilMul, 0.045 * this.recoilMul, isTouch);
    this.bloom = Math.min(1, this.bloom + 0.65 * bloomMul);
    renderer.triggerShake(0.18);
    renderer.spawnShellCasing();
    audio.playShotgunBlast();

    const pellets = 7;
    const cone = player.ads ? 0.075 : 0.14;
    let totalPoints = 0;
    let anyHit = false;
    let bestZone = 'chest';
    let anyKilled = false;
    let multiExpKills = 0;

    for (let p = 0; p < pellets; p++) {
      const offset = ((p / (pellets - 1)) - 0.5) * cone + (Math.random() - 0.5) * 0.02;
      const res = this.resolveHitscanRay(
        player, grid, enemies, props, renderer, audio, onKillCallback, onExplosionSelfDamage, onWallBreach,
        0, 22, 1.15, 0.75, offset, true, 1, onElectricStun
      );
      if (res && res.hit) {
        anyHit = true;
        totalPoints += res.points || 0;
        if (res.zone === 'head') bestZone = 'head';
        if (res.killed) anyKilled = true;
        multiExpKills += res.explosionKills || 0;
      }
    }

    if (anyHit) audio.playHit(bestZone);
    return anyHit
      ? { hit: true, zone: bestZone, killed: anyKilled, points: totalPoints, explosionKills: multiExpKills }
      : { hit: false };
  }

  resolveMelee(player, enemies, renderer, audio, onKillCallback, heavyMelee = false) {
    const dirX = Math.cos(player.angle);
    const dirY = Math.sin(player.angle);
    const centerZ = renderer.zBuffer[renderer.width >> 1];

    let bestEnemy = null;
    let bestDist = heavyMelee ? 1.85 : 1.6;

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.active || e.state === 'dead') continue;
      const dx = toroidalDelta(player.x, e.x);
      const dy = toroidalDelta(player.y, e.y);
      const dist = Math.hypot(dx, dy);
      if (dist > bestDist || dist >= centerZ) continue;

      const dot = (dx * dirX + dy * dirY) / (dist || 1);
      if (dot > 0.66) {
        bestDist = dist;
        bestEnemy = e;
      }
    }

    if (!bestEnemy) return { hit: false };

    const canFinish = bestEnemy.state === 'staggered' || bestEnemy.crippleTimer > 0;
    const baseMelee = canFinish ? 160 : heavyMelee ? 85 : 55;
    const dmg = Math.round(baseMelee * this.damageMul);
    const killed = bestEnemy.takeDamage(dmg, dirX, dirY, heavyMelee ? 5.2 : 3.8, 'chest');
    audio.playHit(canFinish && killed ? 'head' : 'chest');
    renderer.spawnSparks(0xff2222cc, 6);

    let points = 30;
    const finisher = Boolean(canFinish && killed);
    if (killed) {
      points += finisher ? 150 : 70;
      onKillCallback(bestEnemy, 'chest');
    }
    return { hit: true, zone: finisher ? 'head' : 'chest', killed, points, finisher };
  }

  resolveHitscanRay(
    player,
    grid,
    enemies,
    props,
    renderer,
    audio,
    onKillCallback,
    onExplosionSelfDamage,
    onWallBreach,
    spread,
    baseDmg,
    knockback,
    falloffStart = 1.0,
    fixedAngleOffset = 0,
    muteHitAudio = false,
    maxPenetration = 1,
    onElectricStun = null
  ) {
    const shotAngle = player.angle + fixedAngleOffset + (Math.random() - 0.5) * spread;
    const rx = Math.cos(shotAngle);
    const ry = Math.sin(shotAngle);

    const angleDiff = shotAngle - player.angle;
    const halfW = renderer.width * 0.5;
    const h = renderer.height;
    const fovTan = Math.tan(player.fov * 0.5);
    const zoomScale = BASE_FOV_TAN / fovTan;
    const planeScale = fovTan * ((renderer.width / h) / 1.6);
    const colOffset = Math.round((Math.tan(angleDiff) / planeScale) * halfW);
    const col = Math.max(0, Math.min(renderer.width - 1, (halfW | 0) + colOffset));
    const wallDist = renderer.zBuffer[col];

    const totalPitch = player.pitch + (player.recoilPitch || 0);
    const horizon = (h >> 1) + Math.round(totalPitch * h);
    const aimY = h >> 1;

    let hitBarrel = null;
    let barrelT = wallDist;
    for (let i = 0; i < props.length; i++) {
      const pr = props[i];
      if (!pr.active || pr.type !== 'barrel') continue;
      const dx = toroidalDelta(player.x, pr.x);
      const dy = toroidalDelta(player.y, pr.y);
      const proj = dx * rx + dy * ry;
      if (proj <= 0.15 || proj >= barrelT) continue;
      const perpSq = (dx * dx + dy * dy) - proj * proj;
      const rSq = pr.radius * pr.radius;
      if (perpSq > rSq) continue;
      const t = proj - Math.sqrt(rSq - perpSq);
      if (t > 0.15 && t < barrelT) {
        barrelT = t;
        hitBarrel = pr;
      }
    }

    const hits = [];
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.active || e.state === 'dead') continue;

      const dx = toroidalDelta(player.x, e.x);
      const dy = toroidalDelta(player.y, e.y);

      const proj = dx * rx + dy * ry;
      if (proj <= 0.15 || proj >= wallDist) continue;

      const perpSq = (dx * dx + dy * dy) - proj * proj;
      const rSq = e.radius * e.radius;
      if (perpSq > rSq) continue;

      const t = proj - Math.sqrt(rSq - perpSq);
      if (t <= 0.15 || t >= wallDist) continue;

      const bossScale = e.type === 'boss' ? 1.25 : 1.0;
      const spriteHeight = Math.abs((((h * zoomScale) / proj) * bossScale) | 0);
      if (spriteHeight <= 0) continue;
      const hoverOffset = e.type === 'flyer' ? getFlyerHoverOffset(e, spriteHeight) : 0;
      const rawStartY = ((-spriteHeight) >> 1) + horizon + hoverOffset;
      const relY = (aimY - rawStartY) / spriteHeight;

      if (e.type === 'crawler') {
        if (relY < 0.56 || relY > 0.99) continue;
        const zone = relY <= 0.78 ? 'head' : 'chest';
        hits.push({ e, t, zone });
      } else {
        if (relY < 0.02 || relY > 0.98) continue;
        const zone = relY <= 0.27 ? 'head' : relY <= 0.66 ? 'chest' : 'legs';
        hits.push({ e, t, zone });
      }
    }

    hits.sort((a, b) => a.t - b.t);

    if (hitBarrel && (hits.length === 0 || barrelT < hits[0].t)) {
      hitBarrel.hp -= baseDmg;
      if (!muteHitAudio) audio.playHit('chest');
      if (hitBarrel.hp <= 0) {
        hitBarrel.active = false;
        hitBarrel.respawnTimer = 30;
        const exp = this.explodeAt(
          hitBarrel.x, hitBarrel.y, 4.2, 220, grid, enemies, player, renderer, audio, onKillCallback, onExplosionSelfDamage, onWallBreach
        );
        return { hit: true, zone: 'head', killed: exp.kills > 0, points: exp.points + 50, explosionKills: exp.kills };
      }
      return { hit: true, zone: 'chest', killed: false, points: 10 };
    }

    // Si no impactó un zombie o barril, comprobar si dio en una Caja Eléctrica (ELECTRIC_BOX = 5)
    if (hits.length === 0) {
      if (wallDist < renderer.maxDepth) {
        const wx = wrapCoord(player.x + rx * (wallDist + 0.05));
        const wy = wrapCoord(player.y + ry * (wallDist + 0.05));
        const cx = Math.floor(wx);
        const cy = Math.floor(wy);
        if (getCell(grid, cx, cy) === ELECTRIC_BOX) {
          grid[(cy << 6) | cx] = 2;
          audio.playElectricShock();
          renderer.spawnSparks(0xfff8cf38, 10);
          if (onElectricStun) onElectricStun(cx + 0.5, cy + 0.5);
          return { hit: true, zone: 'chest', killed: false, points: 60, electric: true };
        }
        renderer.spawnSparks(Math.random() < 0.35 ? 0xff48b8f8 : 0xff94a3b8, 4);
      }
      return { hit: false };
    }

    let totalPoints = 0;
    let bestZone = hits[0].zone;
    let anyKilled = false;

    const closeBuckshot = falloffStart < 1.0 && hits[0].t < 2.5 ? 2 : maxPenetration;
    const count = Math.min(closeBuckshot, hits.length);
    for (let k = 0; k < count; k++) {
      const { e, t, zone } = hits[k];
      let dmg = baseDmg * this.damageMul * (k > 0 && falloffStart < 1.0 ? 0.65 : 1);
      let knock = knockback;
      let pts = 35;

      if (zone === 'head') {
        dmg = Math.round(baseDmg * (this.hardcoreMode ? 3.6 : 3.2) * this.headDmgMul);
        knock *= 1.3;
        pts = 150;
        bestZone = 'head';
      } else if (zone === 'chest') {
        dmg = Math.round(baseDmg * (this.hardcoreMode ? 0.65 : 0.75) * this.chestDmgMul);
        pts = 40;
      } else {
        dmg = Math.round(baseDmg * (this.hardcoreMode ? 0.38 : 0.45));
        knock *= 0.55;
        pts = 20;
      }

      if (falloffStart < 1.0 && t > 3.5) {
        const att = Math.max(0.25, 1 - (t - 3.5) / 7.5);
        dmg = Math.max(4, Math.round(dmg * att));
      }

      const killed = e.takeDamage(dmg, rx, ry, knock, zone);
      if (killed) {
        pts += zone === 'head' ? 120 : 50;
        if (zone === 'head') renderer.spawnSparks(0xff2848f8, 8);
        anyKilled = true;
        onKillCallback(e, zone);
      }
      totalPoints += pts;
    }

    renderer.spawnSparks(bestZone === 'head' ? 0xff3333ff : 0xff181899, 5);
    if (!muteHitAudio) audio.playHit(bestZone);
    return { hit: true, zone: bestZone, killed: anyKilled, points: totalPoints };
  }

  /**
   * Comprueba si hay un zombie activo en la mira central sin muros delante (para Auto-disparo móvil).
   */
  hasTargetInCrosshair(player, enemies, renderer, minDist = 0.15, maxDist = 12) {
    const rx = Math.cos(player.angle);
    const ry = Math.sin(player.angle);
    const wallDist = renderer.zBuffer[renderer.width >> 1];
    const limit = Math.min(wallDist, maxDist);

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.active || e.state === 'dead') continue;
      const dx = toroidalDelta(player.x, e.x);
      const dy = toroidalDelta(player.y, e.y);
      const proj = dx * rx + dy * ry;
      if (proj <= minDist || proj >= limit) continue;
      const perpSq = (dx * dx + dy * dy) - proj * proj;
      if (perpSq <= e.radius * e.radius) return true;
    }
    return false;
  }
}
