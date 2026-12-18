/**
 * Gestión de enemigos (Walker, Runner, Shadow, Spitter, Boomer),
 * Flow Field local (BFS), proyectiles de ácido, cajas/props y Aliado KENNY (60s con escopeta).
 */

import { ELECTRIC_BOX, MAP_MASK, getCell, getSector, hasLineOfSight, toroidalDelta, toroidalDistSq, wrapCell, wrapCoord } from './map.js';
import { DEFAULT_MAX_DEPTH } from './renderer.js';
import { t } from './i18n.js';

export const MAX_ENEMIES = 48;
export const MAX_PICKUPS = 24;
export const MAX_PROPS = 28;
export const MAX_ACID = 16;

const NUM_CRATES = 8;
const CRATE_RESPAWN_SEC = 16;

const FLOW_RADIUS = 18;
const FLOW_SIDE = FLOW_RADIUS * 2 + 1; // 37x37
const UNVISITED = 255;

export class Enemy {
  constructor() {
    this.active = false;
    this.type = 'walker';
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.radius = 0.30;
    this.hp = 85;
    this.speed = 1.85;
    this.damage = 16;
    this.state = 'chasing';
    this.staggerTimer = 0;
    this.crippleTimer = 0;
    this.burnTimer = 0;
    this.burnTickTimer = 0;
    this.isPyro = false;
    this.attackCooldown = 0;
    this.spitCooldown = 2.0;
    this.spitWindup = 0;
    this.hitFlashTimer = 0;
    this.groanTimer = 2;
    this.phase = Math.random() * Math.PI * 2;
    this.screenY0 = 0;
    this.screenY1 = 0;
  }

  spawn(type, x, y, wave) {
    this.active = true;
    this.type = type;
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.state = 'chasing';
    this.staggerTimer = 0;
    this.crippleTimer = 0;
    this.burnTimer = 0;
    this.burnTickTimer = 0;
    this.isPyro = false;
    this.attackCooldown = 0.4;
    this.spitCooldown = 1.6 + Math.random() * 1.2;
    this.spitWindup = 0;
    this.hitFlashTimer = 0;
    this.groanTimer = 1 + Math.random() * 4;
    this.farTimer = 0;

    const waveScale = 1 + (wave - 1) * 0.08;
    if (type === 'boss') {
      this.hp = Math.round((950 + wave * 120) * waveScale);
      this.speed = 2.65;
      this.damage = 28;
      this.radius = 0.36;
    } else if (type === 'shadow') {
      this.hp = Math.round(210 * waveScale);
      this.speed = Math.min(3.7, 2.85 + (wave - 1) * 0.06);
      this.damage = 16;
      this.radius = 0.30;
    } else if (type === 'runner') {
      this.hp = Math.round(55 * waveScale);
      this.speed = Math.min(3.8, 3.0 + (wave - 1) * 0.08);
      this.damage = 8;
      this.radius = 0.27;
    } else if (type === 'spitter') {
      this.hp = Math.round(62 * waveScale);
      this.speed = Math.min(2.5, 1.75 + (wave - 1) * 0.05);
      this.damage = 8;
      this.radius = 0.28;
    } else if (type === 'boomer') {
      this.hp = Math.round(72 * waveScale);
      this.speed = Math.min(2.9, 2.15 + (wave - 1) * 0.05);
      this.damage = 10;
      this.radius = 0.32;
    } else if (type === 'crawler') {
      this.hp = Math.round(48 * waveScale);
      this.speed = Math.min(3.3, 2.55 + (wave - 1) * 0.07);
      this.damage = 8;
      this.radius = 0.27;
    } else if (type === 'flyer') {
      this.hp = Math.round(52 * waveScale);
      this.speed = Math.min(3.9, 2.95 + (wave - 1) * 0.07);
      this.damage = 9;
      this.radius = 0.26;
    } else {
      this.hp = Math.round(90 * waveScale);
      this.speed = Math.min(2.8, 2.05 + (wave - 1) * 0.06);
      this.damage = 11;
      this.radius = 0.29;
    }
  }

  takeDamage(amount, dirX, dirY, knockback, zone) {
    this.hp -= amount;
    this.hitFlashTimer = 0.09;
    const kbMul = this.type === 'boss' ? 0.2 : this.type === 'shadow' ? 0.35 : 1.0;
    this.vx += dirX * knockback * kbMul;
    this.vy += dirY * knockback * kbMul;

    if (zone === 'head') {
      this.staggerTimer = 0.32;
      this.state = 'staggered';
    } else if (zone === 'legs') {
      this.crippleTimer = 2.8;
      this.staggerTimer = 0.14;
    } else {
      this.staggerTimer = 0.14;
    }

    if (this.hp <= 0) {
      this.active = false;
      this.state = 'dead';
      return true;
    }
    return false;
  }
}

export class EnemyManager {
  constructor() {
    this.enemies = Array.from({ length: MAX_ENEMIES }, () => new Enemy());
    this.pickups = Array.from({ length: MAX_PICKUPS }, (_, idx) => ({
      active: false,
      type: 'ammo',
      x: 0,
      y: 0,
      ttl: 0,
      isCrate: idx < NUM_CRATES,
      respawnTimer: 0,
    }));
    this.props = Array.from({ length: MAX_PROPS }, () => ({
      active: false,
      type: 'lamp',
      x: 0,
      y: 0,
      radius: 0.32,
      hp: 30,
      respawnTimer: 0,
    }));
    this.acidPool = Array.from({ length: MAX_ACID }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      ttl: 0,
    }));

    // Aliado temporal (KENNY / JOSHUA, 60s con AK-47)
    this.ally = {
      active: false,
      name: 'KENNY',
      x: 0,
      y: 0,
      timer: 0,
      maxTimer: 60,
      fireCooldown: 0,
      callCooldown: 0,
      nextNameIdx: 0,
    };

    // Baliza de suministros cada 3 oleadas
    this.beacon = {
      active: false,
      x: 0,
      y: 0,
      pingTimer: 0,
    };

    // Sangre persistente en el suelo (64x64) y límite configurable para PC antigua
    this.bloodGrid = new Uint8Array(4096);
    this.dropBonus = 0;
    this.maxActiveCap = MAX_ENEMIES;
    this.mutator = null; // null | 'overcharge' | 'swarm' | 'acid_fog'
    this.footstepTimer = 0;
    this.rearmBoxes = [];

    this.cratesInitialized = false;

    // Flow Field local preasignado
    this.flowDist = new Uint8Array(FLOW_SIDE * FLOW_SIDE);
    this.bfsQueue = new Int16Array(FLOW_SIDE * FLOW_SIDE * 2);
    this.lastPlayerCellX = -999;
    this.lastPlayerCellY = -999;

    this.wave = 1;
    this.toSpawn = 0;
    this.spawnTimer = 0;
    this.waveBreakTimer = 0;
    this.hordeAwake = false;
    this.graceTimer = 3.0;
  }

  invalidateFlowField() {
    this.lastPlayerCellX = -999;
    this.lastPlayerCellY = -999;
  }

  reset() {
    for (let i = 0; i < MAX_ENEMIES; i++) this.enemies[i].active = false;
    for (let i = 0; i < MAX_PICKUPS; i++) {
      this.pickups[i].active = false;
      this.pickups[i].respawnTimer = 0;
    }
    for (let i = 0; i < MAX_PROPS; i++) {
      this.props[i].active = false;
      this.props[i].respawnTimer = 0;
    }
    for (let i = 0; i < MAX_ACID; i++) this.acidPool[i].active = false;

    this.ally.active = false;
    this.ally.timer = 0;
    this.ally.callCooldown = 0;
    this.beacon.active = false;
    this.bloodGrid.fill(0);
    this.dropBonus = 0;
    this.mutator = null;
    this.footstepTimer = 0;
    this.rearmBoxes = [];
    this.cratesInitialized = false;
    this.hordeAwake = false;
    this.graceTimer = 3.0;
    this.invalidateFlowField();
    this.startWave(1);
  }

  initCrates(grid) {
    const anchors = [
      [27, 32], [37, 32],
      [32, 12], [32, 52],
      [16, 16], [48, 16],
      [16, 48], [48, 48],
    ];
    for (let i = 0; i < NUM_CRATES; i++) {
      let cx = anchors[i][0];
      let cy = anchors[i][1];
      if (getCell(grid, cx, cy) > 0) {
        outer: for (let r = 1; r <= 4; r++) {
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              if (getCell(grid, cx + dx, cy + dy) === 0) {
                cx = wrapCell(cx + dx);
                cy = wrapCell(cy + dy);
                break outer;
              }
            }
          }
        }
      }
      const crate = this.pickups[i];
      crate.active = true;
      crate.type = 'ammo';
      crate.x = cx + 0.5;
      crate.y = cy + 0.5;
      crate.respawnTimer = 0;
    }

    const propTypes = ['barrel', 'lamp', 'crate'];
    let pIdx = 0;
    for (let y = 4; y < 62 && pIdx < MAX_PROPS; y += 11) {
      for (let x = 5; x < 62 && pIdx < MAX_PROPS; x += 13) {
        if (Math.abs(x - 32) <= 2 && Math.abs(y - 32) <= 2) continue;
        if (getCell(grid, x, y) !== 0) continue;
        const pr = this.props[pIdx];
        pr.active = true;
        pr.type = propTypes[pIdx % propTypes.length];
        pr.x = x + 0.5;
        pr.y = y + 0.5;
        pr.hp = 30;
        pr.respawnTimer = 0;
        pIdx++;
      }
    }
    this.cratesInitialized = true;
  }

  markBlood(x, y) {
    const idx = ((Math.floor(y) & MAP_MASK) << 6) | (Math.floor(x) & MAP_MASK);
    this.bloodGrid[idx] = 1;
  }

  stunInRadius(ex, ey, radius, duration) {
    const rSq = radius * radius;
    let count = 0;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      const e = this.enemies[i];
      if (!e.active || e.state === 'dead') continue;
      if (toroidalDistSq(ex, ey, e.x, e.y) <= rSq) {
        e.staggerTimer = Math.max(e.staggerTimer, duration);
        e.state = 'staggered';
        count++;
      }
    }
    return count;
  }

  spawnBeacon(grid, player) {
    for (let attempt = 0; attempt < 32; attempt++) {
      const dist = 16 + Math.random() * 12;
      const ang = Math.random() * Math.PI * 2;
      const bx = wrapCoord(player.x + Math.cos(ang) * dist);
      const by = wrapCoord(player.y + Math.sin(ang) * dist);
      const cx = Math.floor(bx);
      const cy = Math.floor(by);
      if (getCell(grid, cx, cy) === 0) {
        this.beacon.active = true;
        this.beacon.x = cx + 0.5;
        this.beacon.y = cy + 0.5;
        this.beacon.pingTimer = 0.5;
        return true;
      }
    }
    return false;
  }

  spawnBoss(grid, player, wave) {
    let slot = null;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (!this.enemies[i].active) {
        slot = this.enemies[i];
        break;
      }
    }
    if (!slot) return false;
    for (let attempt = 0; attempt < 24; attempt++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 8 + Math.random() * 4;
      const sx = wrapCoord(player.x + Math.cos(ang) * dist);
      const sy = wrapCoord(player.y + Math.sin(ang) * dist);
      const cx = Math.floor(sx);
      const cy = Math.floor(sy);
      if (getCell(grid, cx, cy) === 0) {
        slot.spawn('boss', cx + 0.5, cy + 0.5, wave);
        return true;
      }
    }
    return false;
  }

  registerElectricBoxUsed(cx, cy) {
    if (this.mutator === 'overcharge') {
      this.rearmBoxes.push({ cx, cy, timer: 12.0 });
    }
  }

  startWave(waveNum) {
    this.wave = waveNum;
    this.toSpawn = 6 + waveNum * 3;
    this.spawnTimer = 0.35;
    this.waveBreakTimer = 0;
  }

  getActiveCount() {
    let c = this.toSpawn;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (this.enemies[i].active) c++;
    }
    return c;
  }

  updateFlowField(grid, playerX, playerY) {
    const pcx = Math.floor(playerX) & MAP_MASK;
    const pcy = Math.floor(playerY) & MAP_MASK;
    if (pcx === this.lastPlayerCellX && pcy === this.lastPlayerCellY) return;

    this.lastPlayerCellX = pcx;
    this.lastPlayerCellY = pcy;
    this.flowDist.fill(UNVISITED);

    const centerIdx = FLOW_RADIUS * FLOW_SIDE + FLOW_RADIUS;
    this.flowDist[centerIdx] = 0;

    let head = 0;
    let tail = 0;
    this.bfsQueue[tail++] = FLOW_RADIUS;
    this.bfsQueue[tail++] = FLOW_RADIUS;

    const dirsX = [1, -1, 0, 0];
    const dirsY = [0, 0, 1, -1];

    while (head < tail) {
      const lx = this.bfsQueue[head++];
      const ly = this.bfsQueue[head++];
      const d = this.flowDist[ly * FLOW_SIDE + lx];
      if (d >= FLOW_RADIUS) continue;

      for (let i = 0; i < 4; i++) {
        const nx = lx + dirsX[i];
        const ny = ly + dirsY[i];
        if (nx < 0 || nx >= FLOW_SIDE || ny < 0 || ny >= FLOW_SIDE) continue;

        const nIdx = ny * FLOW_SIDE + nx;
        if (this.flowDist[nIdx] !== UNVISITED) continue;

        const wx = wrapCell(pcx + (nx - FLOW_RADIUS));
        const wy = wrapCell(pcy + (ny - FLOW_RADIUS));
        if (getCell(grid, wx, wy) > 0) continue;

        this.flowDist[nIdx] = d + 1;
        this.bfsQueue[tail++] = nx;
        this.bfsQueue[tail++] = ny;
      }
    }
  }

  getFlowDir(ex, ey) {
    const ecx = Math.floor(ex);
    const ecy = Math.floor(ey);
    const dxCell = Math.round(toroidalDelta(this.lastPlayerCellX, ecx));
    const dyCell = Math.round(toroidalDelta(this.lastPlayerCellY, ecy));

    const lx = FLOW_RADIUS + dxCell;
    const ly = FLOW_RADIUS + dyCell;

    if (lx < 1 || lx >= FLOW_SIDE - 1 || ly < 1 || ly >= FLOW_SIDE - 1) {
      return null;
    }

    let bestDist = this.flowDist[ly * FLOW_SIDE + lx];
    if (bestDist === UNVISITED) return null;

    let bestX = 0;
    let bestY = 0;
    const dirsX = [1, -1, 0, 0];
    const dirsY = [0, 0, 1, -1];

    for (let i = 0; i < 4; i++) {
      const nx = lx + dirsX[i];
      const ny = ly + dirsY[i];
      const d = this.flowDist[ny * FLOW_SIDE + nx];
      if (d < bestDist) {
        bestDist = d;
        bestX = dirsX[i];
        bestY = dirsY[i];
      }
    }

    if (bestX === 0 && bestY === 0) return null;

    // Dirigir hacia el centro de la celda destino evita que el zombie se trabe en esquinas
    const targetX = ecx + bestX + 0.5;
    const targetY = ecy + bestY + 0.5;
    const vx = targetX - ex;
    const vy = targetY - ey;
    const len = Math.hypot(vx, vy) || 1;
    return { x: vx / len, y: vy / len };
  }

  countActiveType(type) {
    let c = 0;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (this.enemies[i].active && this.enemies[i].type === type) c++;
    }
    return c;
  }

  countActiveEnemies() {
    let c = 0;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (this.enemies[i].active) c++;
    }
    return c;
  }

  spawnOne(grid, player, totalKills = 0) {
    if (this.countActiveEnemies() >= this.maxActiveCap) return false;
    let slot = null;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (!this.enemies[i].active) {
        slot = this.enemies[i];
        break;
      }
    }
    if (!slot) return false;

    const pDirX = Math.cos(player.angle);
    const pDirY = Math.sin(player.angle);

    for (let attempt = 0; attempt < 24; attempt++) {
      const dist = 7.5 + Math.random() * 4.0;
      const ang = Math.random() * Math.PI * 2;
      const sx = wrapCoord(player.x + Math.cos(ang) * dist);
      const sy = wrapCoord(player.y + Math.sin(ang) * dist);

      const cx = Math.floor(sx);
      const cy = Math.floor(sy);
      if (getCell(grid, cx, cy) > 0) continue;

      const dx = toroidalDelta(player.x, sx);
      const dy = toroidalDelta(player.y, sy);
      const d = Math.hypot(dx, dy);
      const dot = (dx * pDirX + dy * pDirY) / (d || 1);

      if (d >= 10.2 || dot < 0.2) {
        let type = 'walker';
        if (totalKills >= 50) {
          const maxShadows = Math.min(5, 1 + Math.floor((totalKills - 50) / 10));
          if (this.countActiveType('shadow') < maxShadows && Math.random() < 0.30) {
            type = 'shadow';
          }
        }
        if (type === 'walker') {
          const r = Math.random();
          if (this.mutator === 'swarm') {
            type = r < 0.45 ? 'runner' : r < 0.78 ? 'crawler' : 'flyer';
          } else if (this.wave >= 2 && r < 0.16) type = 'spitter';
          else if (this.wave >= 2 && r < 0.28) type = 'crawler';
          else if (this.wave >= 3 && r < 0.38) type = 'boomer';
          else if (this.wave >= 2 && r < 0.48) type = 'flyer';
          else if (totalKills >= 10 && r < 0.48 + Math.min(0.40, 0.15 + (this.wave - 1) * 0.05)) type = 'runner';
        }
        slot.spawn(type, cx + 0.5, cy + 0.5, this.wave);
        if (type === 'walker' && this.wave >= 3 && Math.random() < 0.14) {
          slot.isPyro = true;
          slot.burnTimer = 14;
          slot.burnTickTimer = 0.35;
        }
        return true;
      }
    }
    return false;
  }

  spawnAcid(sx, sy, tx, ty) {
    for (let i = 0; i < MAX_ACID; i++) {
      const a = this.acidPool[i];
      if (!a.active) {
        const dx = toroidalDelta(sx, tx);
        const dy = toroidalDelta(sy, ty);
        const dist = Math.hypot(dx, dy) || 1;
        a.active = true;
        a.x = sx;
        a.y = sy;
        a.vx = (dx / dist) * 6.0;
        a.vy = (dy / dist) * 6.0;
        a.ttl = 2.4;
        return;
      }
    }
  }

  spawnAlly(grid, player) {
    if (this.ally.active || this.ally.callCooldown > 0) return false;
    for (let attempt = 0; attempt < 16; attempt++) {
      const ang = player.angle + (attempt * 0.4);
      const ax = wrapCoord(player.x + Math.cos(ang) * 2.4);
      const ay = wrapCoord(player.y + Math.sin(ang) * 2.4);
      if (getCell(grid, Math.floor(ax), Math.floor(ay)) === 0) {
        const names = ['KENNY', 'JOSHUA'];
        this.ally.name = names[this.ally.nextNameIdx & 1];
        this.ally.nextNameIdx++;
        this.ally.active = true;
        this.ally.x = ax;
        this.ally.y = ay;
        this.ally.timer = 35;
        this.ally.maxTimer = 35;
        this.ally.fireCooldown = 0.5;
        this.ally.callCooldown = 60; // 35s activo + 25s de descanso
        return true;
      }
    }
    return false;
  }

  updateAlly(dt, grid, player, audio, onAllyKill, onBoomerExplode) {
    if (this.ally.callCooldown > 0) this.ally.callCooldown -= dt;
    if (!this.ally.active) return;

    this.ally.timer -= dt;
    if (this.ally.timer <= 0) {
      this.ally.active = false;
      return;
    }

    // Reutilizar Flow Field del jugador sin colisionar con él
    const dxP = toroidalDelta(this.ally.x, player.x);
    const dyP = toroidalDelta(this.ally.y, player.y);
    const distP = Math.hypot(dxP, dyP);

    if (distP > 3.0) {
      const flow = this.getFlowDir(this.ally.x, this.ally.y);
      const mx = flow ? flow.x : dxP / (distP || 1);
      const my = flow ? flow.y : dyP / (distP || 1);
      const nx = wrapCoord(this.ally.x + mx * 4.7 * dt);
      if (!this.collidesGrid(grid, nx, this.ally.y, 0.25)) this.ally.x = nx;
      const ny = wrapCoord(this.ally.y + my * 4.7 * dt);
      if (!this.collidesGrid(grid, this.ally.x, ny, 0.25)) this.ally.y = ny;

      if (this.collidesGrid(grid, this.ally.x, this.ally.y, 0.25) && getCell(grid, Math.floor(this.ally.x), Math.floor(this.ally.y)) === 0) {
        this.ally.x = wrapCoord(this.ally.x + ((Math.floor(this.ally.x) + 0.5) - this.ally.x) * Math.min(1, dt * 8));
        this.ally.y = wrapCoord(this.ally.y + ((Math.floor(this.ally.y) + 0.5) - this.ally.y) * Math.min(1, dt * 8));
      }
    }

    this.ally.fireCooldown -= dt;
    if (this.ally.fireCooldown <= 0) {
      // Buscar zombie visible más cercano dentro de 11.5 celdas
      let target = null;
      let bestDistSq = 11.5 * 11.5;
      for (let i = 0; i < MAX_ENEMIES; i++) {
        const e = this.enemies[i];
        if (!e.active || e.state === 'dead') continue;
        const dSq = toroidalDistSq(this.ally.x, this.ally.y, e.x, e.y);
        if (dSq < bestDistSq && hasLineOfSight(grid, this.ally.x, this.ally.y, e.x, e.y)) {
          bestDistSq = dSq;
          target = e;
        }
      }

      if (target) {
        this.ally.fireCooldown = 0.16; // Ráfaga rápida de AK-47 (~250 DPS)
        const dx = toroidalDelta(this.ally.x, target.x);
        const dy = toroidalDelta(this.ally.y, target.y);
        const dist = Math.hypot(dx, dy) || 1;
        const dmg = 40;

        const pDirX = Math.cos(player.angle);
        const pDirY = Math.sin(player.angle);
        const toAllyX = -dxP / (distP || 1);
        const toAllyY = -dyP / (distP || 1);
        const pan = pDirX * toAllyY - pDirY * toAllyX;
        audio.playAllyAk(pan, Math.max(0.15, 1 - distP / DEFAULT_MAX_DEPTH));

        const killed = target.takeDamage(dmg, dx / dist, dy / dist, 1.4, 'chest');
        if (killed) {
          if (target.type === 'boomer' && onBoomerExplode) {
            onBoomerExplode(target.x, target.y);
          }
          this.spawnPickup(target.x, target.y, player.hp);
          onAllyKill(target);
        }
      } else {
        this.ally.fireCooldown = 0.15;
      }
    }
  }

  spawnPickup(x, y, playerHp) {
    this.markBlood(x, y);
    const armoryBonus = getSector(x, y).index === 3 ? 0.15 : 0;
    if (Math.random() > 0.45 + this.dropBonus + armoryBonus) return;
    for (let i = NUM_CRATES; i < MAX_PICKUPS; i++) {
      const p = this.pickups[i];
      if (!p.active) {
        p.active = true;
        p.type = (playerHp < 55 && Math.random() < 0.55) || Math.random() < 0.28 ? 'medkit' : 'ammo';
        p.x = x;
        p.y = y;
        p.ttl = 28;
        return;
      }
    }
  }

  markCrater(x, y) {
    const cx = Math.floor(x) & MAP_MASK;
    const cy = Math.floor(y) & MAP_MASK;
    this.bloodGrid[(cy << 6) | cx] = 2;
  }

  collidesGrid(grid, cx, cy, r) {
    const minX = Math.floor(cx - r);
    const maxX = Math.floor(cx + r);
    const minY = Math.floor(cy - r);
    const maxY = Math.floor(cy + r);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (getCell(grid, x, y) > 0) return true;
      }
    }
    return false;
  }

  update(dt, grid, player, weapons, audio, onPlayerDamage, onPickup, totalKills = 0, playerMoved = false, onAllyKill = null, onBoomerExplode = null, maxDepth = DEFAULT_MAX_DEPTH, weather = 'clear', onBurnKill = null) {
    if (!this.cratesInitialized) this.initCrates(grid);
    this.updateFlowField(grid, player.x, player.y);

    if (!this.hordeAwake) {
      this.graceTimer -= dt;
      if (playerMoved || this.graceTimer <= 0) {
        this.hordeAwake = true;
      }
    }

    if (this.hordeAwake && this.toSpawn > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        if (this.spawnOne(grid, player, totalKills)) {
          this.toSpawn--;
        }
        this.spawnTimer = Math.max(0.35, 0.98 - this.wave * 0.06);
      }
    } else if (this.hordeAwake && this.toSpawn === 0) {
      let alive = 0;
      for (let i = 0; i < MAX_ENEMIES; i++) {
        if (this.enemies[i].active) alive++;
      }
      if (alive === 0) {
        this.waveBreakTimer += dt;
        if (this.waveBreakTimer >= 2.2) {
          this.startWave(this.wave + 1);
        }
      }
    }

    const pDirX = Math.cos(player.angle);
    const pDirY = Math.sin(player.angle);

    for (let i = 0; i < MAX_ENEMIES; i++) {
      const e = this.enemies[i];
      if (!e.active) continue;

      if (e.hitFlashTimer > 0) e.hitFlashTimer -= dt;
      if (e.attackCooldown > 0) e.attackCooldown -= dt;
      if (e.crippleTimer > 0) e.crippleTimer -= dt;

      if (e.burnTimer > 0) {
        const rainExt = e.isPyro ? 0.35 : (weather === 'rain' || weather === 'storm') ? 2.0 : 1.0;
        e.burnTimer -= dt * rainExt;
        e.burnTickTimer -= dt;
        if (e.burnTickTimer <= 0) {
          e.burnTickTimer = 0.25;
          if (!e.isPyro) {
            const burnedOut = e.takeDamage(6, 0, 0, 0, 'chest');
            if (burnedOut) {
              if (e.type === 'boomer' && onBoomerExplode) onBoomerExplode(e.x, e.y);
              this.spawnPickup(e.x, e.y, player.hp);
              if (onBurnKill) onBurnKill(e);
              continue;
            }
          }
        }
      }

      if (e.staggerTimer > 0) {
        e.staggerTimer -= dt;
        if (e.staggerTimer <= 0) e.state = 'chasing';
      }

      const dx = toroidalDelta(e.x, player.x);
      const dy = toroidalDelta(e.y, player.y);
      const dist = Math.hypot(dx, dy);

      // Si un zombie queda lejos o atascado demasiado tiempo (>10s), reubicarlo cerca
      const relocateDist = Math.max(13.5, maxDepth + 1.5);
      if (dist > relocateDist) {
        e.farTimer += dt;
        if (e.farTimer >= 10) {
          e.farTimer = 0;
          for (let attempt = 0; attempt < 16; attempt++) {
            const ang = player.angle + Math.PI + (Math.random() - 0.5) * 2.2;
            const r = 6.5 + Math.random() * 4.0;
            const nx = wrapCoord(player.x + Math.cos(ang) * r);
            const ny = wrapCoord(player.y + Math.sin(ang) * r);
            if (getCell(grid, nx, ny) === 0) {
              e.x = Math.floor(nx) + 0.5;
              e.y = Math.floor(ny) + 0.5;
              break;
            }
          }
        }
      } else {
        e.farTimer = 0;
      }

      e.groanTimer -= dt;
      if (e.groanTimer <= 0) {
        e.groanTimer = 3.5 + Math.random() * 5;
        if (dist < DEFAULT_MAX_DEPTH) {
          const toEnemyX = -dx / (dist || 1);
          const toEnemyY = -dy / (dist || 1);
          const pan = pDirX * toEnemyY - pDirY * toEnemyX;
          const vol = Math.max(0, 1 - dist / DEFAULT_MAX_DEPTH);
          audio.playZombieGroan(pan, vol);
        }
      }

      // Ataque a distancia del Spitter con telegrafiado previo (0.35s)
      let creepMul = 1.0;
      if (e.type === 'spitter' && e.state !== 'staggered' && dist >= 3.8 && dist <= 8.5) {
        if (hasLineOfSight(grid, e.x, e.y, player.x, player.y)) {
          creepMul = 0.45;
          if (e.spitWindup > 0) {
            e.spitWindup -= dt;
            if (e.spitWindup <= 0) {
              this.spawnAcid(e.x, e.y, player.x, player.y);
            }
          } else {
            e.spitCooldown -= dt;
            if (e.spitCooldown <= 0) {
              e.spitCooldown = 2.1;
              e.spitWindup = 0.35;
              e.hitFlashTimer = 0.22;
              const toEnemyX = -dx / (dist || 1);
              const toEnemyY = -dy / (dist || 1);
              const pan = pDirX * toEnemyY - pDirY * toEnemyX;
              audio.playSpitWindup(pan, Math.max(0.15, 1 - dist / DEFAULT_MAX_DEPTH));
            }
          }
        }
      }

      if (dist <= 0.76 && e.state !== 'staggered') {
        if (e.attackCooldown <= 0) {
          e.attackCooldown = 1.15;
          onPlayerDamage(e.damage, e.x, e.y);
        }
      }

      let moveX = 0;
      let moveY = 0;
      if (e.state !== 'staggered' && dist > 0.45) {
        const flow = dist > 1.4 ? this.getFlowDir(e.x, e.y) : null;
        if (flow) {
          moveX = flow.x;
          moveY = flow.y;
        } else {
          moveX = dx / (dist || 1);
          moveY = dy / (dist || 1);
        }

        if ((e.type === 'runner' || e.type === 'shadow' || e.type === 'flyer') && dist > 1.2) {
          e.phase += dt * 7;
          const osc = Math.sin(e.phase) * 0.45;
          const ox = moveX;
          const oy = moveY;
          moveX = ox - oy * osc;
          moveY = oy + ox * osc;
          const mLen = Math.hypot(moveX, moveY) || 1;
          moveX /= mLen;
          moveY /= mLen;
        } else if (e.type === 'walker' && dist > 1.6) {
          const flank = ((i % 5) - 2) * 0.16;
          const ox = moveX;
          const oy = moveY;
          moveX = ox - oy * flank;
          moveY = oy + ox * flank;
          const mLen = Math.hypot(moveX, moveY) || 1;
          moveX /= mLen;
          moveY /= mLen;
        }
      }

      let sepX = 0;
      let sepY = 0;
      for (let j = 0; j < MAX_ENEMIES; j++) {
        if (i === j || !this.enemies[j].active) continue;
        const other = this.enemies[j];
        const sdx = toroidalDelta(other.x, e.x);
        const sdy = toroidalDelta(other.y, e.y);
        const sdSq = sdx * sdx + sdy * sdy;
        if (sdSq > 0.0001 && sdSq < 0.56) {
          const sd = Math.sqrt(sdSq);
          sepX += (sdx / sd) * (0.75 - sd);
          sepY += (sdy / sd) * (0.75 - sd);
        }
      }

      const curSpeed = (e.crippleTimer > 0 ? e.speed * 0.5 : e.speed) * creepMul *
        (getSector(e.x, e.y).index === 1 && ((Math.floor(e.x) ^ Math.floor(e.y)) & 3) === 0 ? 0.8 : 1.0);
      const stepX = (moveX * curSpeed + sepX * 1.8 + e.vx) * dt;
      const stepY = (moveY * curSpeed + sepY * 1.8 + e.vy) * dt;

      e.vx *= Math.max(0, 1 - dt * 10);
      e.vy *= Math.max(0, 1 - dt * 10);

      const nx = wrapCoord(e.x + stepX);
      if (!this.collidesGrid(grid, nx, e.y, e.radius)) e.x = nx;

      const ny = wrapCoord(e.y + stepY);
      if (!this.collidesGrid(grid, e.x, ny, e.radius)) e.y = ny;

      // Seguridad anti-atasco: si por separación o esquina quedó rozando un muro, empujar hacia el centro de su celda
      if (this.collidesGrid(grid, e.x, e.y, e.radius)) {
        const cxCenter = Math.floor(e.x) + 0.5;
        const cyCenter = Math.floor(e.y) + 0.5;
        if (getCell(grid, Math.floor(e.x), Math.floor(e.y)) === 0) {
          e.x = wrapCoord(e.x + (cxCenter - e.x) * Math.min(1, dt * 8));
          e.y = wrapCoord(e.y + (cyCenter - e.y) * Math.min(1, dt * 8));
        }
      }
    }

    // Proyectiles de ácido (Spitter)
    for (let i = 0; i < MAX_ACID; i++) {
      const a = this.acidPool[i];
      if (!a.active) continue;
      a.x = wrapCoord(a.x + a.vx * dt);
      a.y = wrapCoord(a.y + a.vy * dt);
      a.ttl -= dt;
      if (a.ttl <= 0 || getCell(grid, Math.floor(a.x), Math.floor(a.y)) > 0) {
        a.active = false;
        continue;
      }
      if (toroidalDistSq(a.x, a.y, player.x, player.y) < 0.22) {
        a.active = false;
        onPlayerDamage(10, a.x, a.y);
      }
    }

    // Aliado KENNY
    if (onAllyKill) {
      this.updateAlly(dt, grid, player, audio, onAllyKill, onBoomerExplode);
    }

    // Pisadas traseras de alerta (< 2.6 celdas detrás del jugador)
    this.footstepTimer -= dt;
    if (this.footstepTimer <= 0) {
      this.footstepTimer = 0.55;
      for (let i = 0; i < MAX_ENEMIES; i++) {
        const e = this.enemies[i];
        if (!e.active || e.state === 'dead') continue;
        const dx = toroidalDelta(e.x, player.x);
        const dy = toroidalDelta(e.y, player.y);
        const dSq = dx * dx + dy * dy;
        if (dSq < 6.76 && (dx * pDirX + dy * pDirY) > 0.2) {
          const dist = Math.sqrt(dSq) || 1;
          const pan = pDirX * (-dy / dist) - pDirY * (-dx / dist);
          const subMul = getSector(player.x, player.y).index === 2 ? 1.35 : 1.0;
          audio.playFootstepBehind(pan, Math.min(1, (1 - dist / 2.6) * subMul));
          break;
        }
      }
    }

    // Re-armar cajas eléctricas en mutador Sobrecarga
    for (let i = this.rearmBoxes.length - 1; i >= 0; i--) {
      this.rearmBoxes[i].timer -= dt;
      if (this.rearmBoxes[i].timer <= 0) {
        const b = this.rearmBoxes[i];
        grid[(b.cy << 6) | b.cx] = ELECTRIC_BOX;
        this.rearmBoxes.splice(i, 1);
      }
    }

    // Baliza de suministros
    if (this.beacon.active) {
      const dxB = toroidalDelta(player.x, this.beacon.x);
      const dyB = toroidalDelta(player.y, this.beacon.y);
      const distB = Math.hypot(dxB, dyB);
      this.beacon.pingTimer -= dt;
      if (this.beacon.pingTimer <= 0) {
        this.beacon.pingTimer = 2.6;
        const toBx = -dxB / (distB || 1);
        const toBy = -dyB / (distB || 1);
        const pan = pDirX * toBy - pDirY * toBx;
        const vol = Math.max(0.15, 1 - distB / 28);
        audio.playBeaconPing(pan, vol);
      }
      if (distB < 0.9) {
        this.beacon.active = false;
        player.heal(35);
        weapons.grenades = Math.min(4, weapons.grenades + 1);
        const ammoMsg = weapons.addAmmoFromPickup(true);
        audio.playUnlock();
        onPickup(t('beaconPickup', { ammo: ammoMsg }));
      }
    }

    // Pickups y cajas de munición
    for (let i = 0; i < MAX_PICKUPS; i++) {
      const p = this.pickups[i];
      if (!p.active) {
        if (p.isCrate && p.respawnTimer > 0) {
          p.respawnTimer -= dt;
          if (p.respawnTimer <= 0) p.active = true;
        }
        continue;
      }

      if (!p.isCrate) {
        p.ttl -= dt;
        if (p.ttl <= 0) {
          p.active = false;
          continue;
        }
      }

      const dSq = toroidalDistSq(player.x, player.y, p.x, p.y);
      if (dSq < 0.56) {
        if (p.type === 'medkit' && player.hp < player.getHealCap()) {
          player.heal(25);
          p.active = false;
          audio.playPickup();
          onPickup('+25 SALUD');
        } else if (p.type === 'ammo') {
          const msg = weapons.addAmmoFromPickup(p.isCrate);
          p.active = false;
          if (p.isCrate) p.respawnTimer = CRATE_RESPAWN_SEC;
          audio.playPickup();
          onPickup(msg);
        }
      }
    }

    // Respawn de barriles explosivos
    for (let i = 0; i < MAX_PROPS; i++) {
      const pr = this.props[i];
      if (!pr.active && pr.type === 'barrel' && pr.respawnTimer > 0) {
        pr.respawnTimer -= dt;
        if (pr.respawnTimer <= 0) {
          pr.active = true;
          pr.hp = 30;
        }
      }
    }
  }
}
