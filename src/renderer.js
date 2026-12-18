/**
 * Motor de Raycasting 2.5D sobre Framebuffer Uint32Array:
 * - Resolución dinámica (320x200 / 480x300) y toggles de rendimiento para PC antigua
 * - 3 LUTs de niebla (Normal, Carmesí, Peligro) + profundidad dinámica (Modo Apagón)
 * - Dithering Bayer 4x4, bordes oscurecidos, sangre persistente y Fullbright (alpha=254)
 * - Trazadoras balísticas, partículas (casquillos/chispas) y haz vertical de baliza
 */

import { MAP_MASK, getCell, toroidalDelta, toroidalDistSq } from './map.js';
import { TEX_SIZE, WEAPON_W, WEAPON_H } from './assets.js';

export const DEFAULT_MAX_DEPTH = 12;
export const BASE_FOV_TAN = Math.tan(((66 * Math.PI) / 180) * 0.5);

export function getFlyerHoverOffset(ent, spriteHeight) {
  return Math.round(-spriteHeight * 0.28 + Math.sin(performance.now() * 0.008 + ent.x) * (spriteHeight * 0.05));
}
const FOG_LEVELS = 32;
const MAX_SPRITES = 160;
const MAX_PARTICLES = 64;
const MAX_TRACERS = 8;

const BAYER_SHIFT = new Int8Array([
  -2,  0, -1,  1,
   1, -1,  1,  0,
  -1,  1, -2,  0,
   1,  0,  1, -1,
]);

function buildFogLut(rMul, gMul, bMul) {
  const buildChan = (m) => {
    const lut = new Uint8Array(FOG_LEVELS * 256);
    for (let lvl = 0; lvl < FOG_LEVELS; lvl++) {
      const f = lvl / (FOG_LEVELS - 1);
      const base = lvl << 8;
      for (let c = 0; c < 256; c++) {
        const v = (c * f * m) | 0;
        lut[base | c] = v > 255 ? 255 : v;
      }
    }
    return lut;
  };
  return { r: buildChan(rMul), g: buildChan(gMul), b: buildChan(bMul) };
}

export class Renderer {
  constructor(canvas, assets) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.assets = assets;

    this.muzzleFlashFrames = 0;
    this.lightningFlash = 0;
    this.weather = 'clear';
    this.shakeTimer = 0;
    this.pulseTime = 0;
    this.maxDepth = DEFAULT_MAX_DEPTH;

    // Opciones de rendimiento configurables
    this.enableFloorCasting = true;
    this.enableDithering = true;
    this.enableParticles = true;
    this.enableCrt = false;
    this.showMinimap = true;
    this.chromaticFrames = 0;

    // Bitfield de exploración de 512 bytes (64x64 / 8)
    this.exploredBits = new Uint8Array(512);

    this.spriteIndices = new Uint16Array(MAX_SPRITES);
    this.spriteDistSq = new Float32Array(MAX_SPRITES);

    // Pools de partículas (casquillos/chispas) y trazadoras en pantalla
    this.particles = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      color: 0xffffffff,
    }));
    this.tracers = Array.from({ length: MAX_TRACERS }, () => ({
      active: false,
      x0: 0,
      y0: 0,
      x1: 0,
      y1: 0,
      life: 0,
    }));
    this.explosions = Array.from({ length: 8 }, () => ({
      active: false,
      x: 0,
      y: 0,
      timer: 0,
      maxTimer: 0.40,
      radius: 3.5,
      isEmp: false,
    }));
    this.bombMarkers = Array.from({ length: 4 }, () => ({
      active: false,
      x: 0,
      y: 0,
      timer: 0,
      maxTimer: 1.35,
    }));

    this.lutNormal = buildFogLut(1.0, 1.0, 1.0);
    this.lutCrimson = buildFogLut(1.38, 0.65, 0.65);
    this.lutDanger = buildFogLut(1.45, 0.80, 0.55);
    this.activeLut = this.lutNormal;

    this.allyDraw = { visible: false, name: 'KENNY', screenX: 0, topY: 0, dist: 99, ratio: 1 };
    this.damageArc = { timer: 0, angle: 0 };
    this.rainDrops = Array.from({ length: 64 }, () => ({
      x: Math.random(),
      y: Math.random(),
      speed: 1.4 + Math.random() * 0.9,
    }));
    this.stars = Array.from({ length: 40 }, () => ({
      x: Math.random(),
      y: Math.random() * 0.44,
      bright: Math.random() > 0.55,
    }));
    this.showDebug = false;
    this.debugInfo = '';
    this.setResolution(canvas.width, canvas.height);
  }

  setResolution(w, h) {
    this.canvas.width = w;
    this.canvas.height = h;
    this.width = w;
    this.height = h;
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.font = 'bold 8px monospace';
    this.ctx.textAlign = 'center';
    this.imageData = this.ctx.createImageData(w, h);
    this.buf32 = new Uint32Array(this.imageData.data.buffer);
    this.zBuffer = new Float32Array(w);
  }

  triggerMuzzleFlash(frames = 3) {
    this.muzzleFlashFrames = frames;
  }

  triggerShake(seconds = 0.2) {
    this.shakeTimer = Math.max(this.shakeTimer, seconds);
  }

  triggerExplosion(x, y, radius = 3.5, isEmp = false) {
    for (let i = 0; i < this.explosions.length; i++) {
      const ex = this.explosions[i];
      if (!ex.active) {
        ex.active = true;
        ex.x = x;
        ex.y = y;
        ex.timer = ex.maxTimer;
        ex.radius = radius;
        ex.isEmp = Boolean(isEmp);
        return;
      }
    }
  }

  triggerBombMarker(x, y, duration = 1.35) {
    for (let i = 0; i < this.bombMarkers.length; i++) {
      const bm = this.bombMarkers[i];
      if (!bm.active) {
        bm.active = true;
        bm.x = x;
        bm.y = y;
        bm.timer = duration;
        bm.maxTimer = duration;
        return;
      }
    }
  }

  triggerDamageArc(relAngle) {
    this.damageArc.timer = 0.48;
    this.damageArc.angle = relAngle;
    this.chromaticFrames = 2;
  }

  resetExploration() {
    this.exploredBits.fill(0);
  }

  markExplored(px, py) {
    const cx0 = Math.floor(px);
    const cy0 = Math.floor(py);
    for (let dy = -5; dy <= 5; dy++) {
      for (let dx = -5; dx <= 5; dx++) {
        if (dx * dx + dy * dy > 25) continue;
        const wx = (cx0 + dx) & MAP_MASK;
        const wy = (cy0 + dy) & MAP_MASK;
        this.exploredBits[(wy << 3) | (wx >> 3)] |= 1 << (wx & 7);
      }
    }
  }

  spawnTracer(offsetX = 0) {
    if (!this.enableParticles) return;
    for (let i = 0; i < MAX_TRACERS; i++) {
      const tr = this.tracers[i];
      if (!tr.active) {
        tr.active = true;
        tr.x0 = (this.width >> 1) + 22;
        tr.y0 = this.height - 26;
        tr.x1 = (this.width >> 1) + Math.round(offsetX * 140);
        tr.y1 = this.height >> 1;
        tr.life = 0.055;
        return;
      }
    }
  }

  spawnShellCasing() {
    if (!this.enableParticles) return;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.x = (this.width >> 1) + 20;
        p.y = this.height - 34;
        p.vx = 55 + Math.random() * 45;
        p.vy = -55 - Math.random() * 35;
        p.life = 0.45;
        p.color = 0xff38b8e8; // Latón ABGR
        return;
      }
    }
  }

  spawnSparks(color = 0xff2222dd, count = 5) {
    if (!this.enableParticles) return;
    let spawned = 0;
    for (let i = 0; i < MAX_PARTICLES && spawned < count; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.x = (this.width >> 1) + (Math.random() - 0.5) * 10;
        p.y = (this.height >> 1) + (Math.random() - 0.5) * 10;
        p.vx = (Math.random() - 0.5) * 110;
        p.vy = (Math.random() - 0.5) * 90 - 20;
        p.life = 0.22 + Math.random() * 0.15;
        p.color = color;
        spawned++;
      }
    }
  }

  shadeColor(abgr, level) {
    const base = level << 8;
    const lut = this.activeLut;
    const r = lut.r[base | (abgr & 0xff)];
    const g = lut.g[base | ((abgr >>> 8) & 0xff)];
    const b = lut.b[base | ((abgr >>> 16) & 0xff)];
    return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
  }

  getFogLevel(dist, flashBoost) {
    let t = 1 - dist / this.maxDepth;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    let lvl = (t * (FOG_LEVELS - 1)) | 0;
    if (flashBoost > 0) {
      lvl += flashBoost;
      if (lvl >= FOG_LEVELS) lvl = FOG_LEVELS - 1;
    }
    return lvl;
  }

  render(
    grid,
    player,
    enemies,
    pickups,
    weaponState,
    props = [],
    acidPool = [],
    ally = null,
    beacon = null,
    bloodGrid = null,
    kills = 0,
    dt = 0.016
  ) {
    const w = this.width;
    const h = this.height;
    const buf = this.buf32;
    const maxDepth = this.maxDepth;

    this.pulseTime += dt;
    if (player.hp <= 25 && Math.sin(this.pulseTime * 10) > 0) {
      this.activeLut = this.lutDanger;
    } else if (kills >= 50) {
      this.activeLut = this.lutCrimson;
    } else {
      this.activeLut = this.lutNormal;
    }

    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.8);
    }
    const boltBoost = this.lightningFlash > 0 ? Math.round(this.lightningFlash * 10) : 0;
    const flashBoost = (this.muzzleFlashFrames > 0 ? 9 : 0) + boltBoost;
    if (this.muzzleFlashFrames > 0) this.muzzleFlashFrames--;

    let shakeY = 0;
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      shakeY = Math.round((Math.random() - 0.5) * 10);
    }

    const totalPitch = player.pitch + (player.recoilPitch || 0);
    const pitchOffset = Math.round(totalPitch * h) + shakeY;
    const horizon = (h >> 1) + pitchOffset;

    const dirX = Math.cos(player.angle);
    const dirY = Math.sin(player.angle);
    const fovFactor = Math.tan(player.fov * 0.5);
    const zoomScale = BASE_FOV_TAN / fovFactor;
    const planeScale = fovFactor * ((w / h) / 1.6);
    const planeX = -dirY * planeScale;
    const planeY = dirX * planeScale;

    const rayDirX0 = dirX - planeX;
    const rayDirY0 = dirY - planeY;
    const rayDirX1 = dirX + planeX;
    const rayDirY1 = dirY + planeY;
    const posZ = 0.5 * h * zoomScale;
    const floors = this.assets.floors;
    const lut = this.activeLut;
    const isCrimson = this.activeLut === this.lutCrimson;
    const useFloor = this.enableFloorCasting;
    const useDither = this.enableDithering;
    const useBlood = this.enableParticles && bloodGrid !== null;

    // 1. Techo + Suelo (Floor Casting por sector con opción rápida para PC antigua)
    for (let y = 0; y < h; y++) {
      const rowOffset = y * w;
      if (y < horizon) {
        const d = (horizon - y) / (h * 0.5);
        const shade = Math.min(255, (10 + d * 24 + flashBoost * 2) | 0);
        const r = isCrimson || this.weather === 'ash' || this.weather === 'bomb' ? Math.min(255, shade + 14) : shade;
        const b = isCrimson ? shade : Math.min(255, shade + 6 + boltBoost * 5);
        const g = Math.min(255, shade + boltBoost * 2);
        const col = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        buf.fill(col, rowOffset, rowOffset + w);
      } else if (y === horizon) {
        buf.fill(0xff08080a, rowOffset, rowOffset + w);
      } else if (!useFloor) {
        const d = (y - horizon) / (h * 0.5);
        const r = Math.min(255, (14 + d * 28 + flashBoost * 2) | 0);
        const g = Math.min(255, (13 + d * 24 + flashBoost * 2) | 0);
        const b = Math.min(255, (14 + d * 22 + flashBoost * 2) | 0);
        const col = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        buf.fill(col, rowOffset, rowOffset + w);
      } else {
        const p = y - horizon;
        const rowDist = posZ / p;
        if (rowDist >= maxDepth) {
          buf.fill(0xff08080a, rowOffset, rowOffset + w);
          continue;
        }
        const baseFog = this.getFogLevel(rowDist, flashBoost);
        const floorStepX = (rowDist * (rayDirX1 - rayDirX0)) / w;
        const floorStepY = (rowDist * (rayDirY1 - rayDirY0)) / w;
        let floorX = player.x + rowDist * rayDirX0;
        let floorY = player.y + rowDist * rayDirY0;
        const yBayer = (y & 3) << 2;

        for (let x = 0; x < w; x++) {
          const fxInt = (floorX + 64) | 0;
          const fyInt = (floorY + 64) | 0;
          const sectorIdx = ((fxInt & 32) >>> 5) | ((fyInt & 32) >>> 4);
          const fTex = floors[sectorIdx];

          const tx = (floorX * TEX_SIZE) & 63;
          const ty = (floorY * TEX_SIZE) & 63;
          floorX += floorStepX;
          floorY += floorStepY;

          let lvl = baseFog;
          if (useDither) {
            lvl += BAYER_SHIFT[yBayer | (x & 3)];
            if (lvl < 0) lvl = 0;
            else if (lvl >= FOG_LEVELS) lvl = FOG_LEVELS - 1;
          }
          const fogBase = lvl << 8;

          let raw = fTex[(ty << 6) | tx];
          const bVal = useBlood ? bloodGrid[((fyInt & MAP_MASK) << 6) | (fxInt & MAP_MASK)] : 0;
          if (bVal === 1) {
            const dxB = tx - 32;
            const dyB = ty - 32;
            if (dxB * dxB + dyB * dyB < 260) {
              raw = 0xff16167a;
            }
          } else if (bVal === 2) {
            const dxB = tx - 32;
            const dyB = ty - 32;
            if (dxB * dxB + dyB * dyB < 420) {
              raw = 0xff18181b;
            }
          }

          const r = lut.r[fogBase | (raw & 0xff)];
          const g = lut.g[fogBase | ((raw >>> 8) & 0xff)];
          const b = lut.b[fogBase | ((raw >>> 16) & 0xff)];
          buf[rowOffset + x] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        }
      }
    }

    // Estrellas ligeras en el cielo antes de dibujar muros (quedan ocluidas automáticamente)
    if (this.enableParticles && this.weather !== 'storm' && this.weather !== 'rain' && horizon > 4) {
      const yawTurn = player.angle / (Math.PI * 2);
      for (let i = 0; i < this.stars.length; i++) {
        const st = this.stars[i];
        const sx = (((((st.x - yawTurn) % 1) + 1) % 1) * w) | 0;
        const sy = (st.y * horizon) | 0;
        if (sx >= 0 && sx < w && sy >= 0 && sy < horizon) {
          buf[sy * w + sx] = st.bright ? 0xffcbd5e1 : 0xff64748b;
        }
      }
    }

    // 2. Raycasting DDA de muros
    for (let x = 0; x < w; x++) {
      const cameraX = (2 * x) / w - 1;
      const rayDirX = dirX + planeX * cameraX;
      const rayDirY = dirY + planeY * cameraX;

      let mapX = Math.floor(player.x);
      let mapY = Math.floor(player.y);

      const deltaDistX = rayDirX === 0 ? 1e30 : Math.abs(1 / rayDirX);
      const deltaDistY = rayDirY === 0 ? 1e30 : Math.abs(1 / rayDirY);

      let stepX;
      let stepY;
      let sideDistX;
      let sideDistY;

      if (rayDirX < 0) {
        stepX = -1;
        sideDistX = (player.x - mapX) * deltaDistX;
      } else {
        stepX = 1;
        sideDistX = (mapX + 1.0 - player.x) * deltaDistX;
      }

      if (rayDirY < 0) {
        stepY = -1;
        sideDistY = (player.y - mapY) * deltaDistY;
      } else {
        stepY = 1;
        sideDistY = (mapY + 1.0 - player.y) * deltaDistY;
      }

      let hit = 0;
      let side = 0;
      let perpWallDist = maxDepth;

      for (let step = 0; step < 32; step++) {
        if (sideDistX < sideDistY) {
          sideDistX += deltaDistX;
          mapX += stepX;
          side = 0;
        } else {
          sideDistY += deltaDistY;
          mapY += stepY;
          side = 1;
        }

        const estDist = side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY;
        if (estDist >= maxDepth) {
          perpWallDist = maxDepth;
          break;
        }

        const cell = getCell(grid, mapX, mapY);
        if (cell > 0) {
          hit = cell;
          perpWallDist = estDist;
          break;
        }
      }

      if (perpWallDist < 0.05) perpWallDist = 0.05;
      this.zBuffer[x] = perpWallDist;

      if (hit === 0 || perpWallDist >= maxDepth) continue;

      const lineHeight = ((h * zoomScale) / perpWallDist) | 0;
      let drawStart = ((-lineHeight) >> 1) + horizon;
      let drawEnd = (lineHeight >> 1) + horizon;
      if (drawStart < 0) drawStart = 0;
      if (drawEnd >= h) drawEnd = h - 1;

      const wallX = side === 0
        ? player.y + perpWallDist * rayDirY
        : player.x + perpWallDist * rayDirX;
      const fracX = wallX - Math.floor(wallX);

      let texX = (fracX * TEX_SIZE) | 0;
      if (side === 0 && rayDirX > 0) texX = TEX_SIZE - texX - 1;
      if (side === 1 && rayDirY < 0) texX = TEX_SIZE - texX - 1;
      texX &= MAP_MASK;

      const tex = this.assets.walls[hit] || this.assets.walls[1];
      let baseFog = this.getFogLevel(perpWallDist, flashBoost);
      if (side === 1) baseFog = (baseFog * 0.78) | 0;
      if (texX < 2 || texX > 61) baseFog = Math.max(0, baseFog - 2);

      const texStep = TEX_SIZE / lineHeight;
      let texPos = (drawStart - horizon + lineHeight * 0.5) * texStep;
      const xBayer = x & 3;

      for (let y = drawStart; y <= drawEnd; y++) {
        const texY = (texPos | 0) & 63;
        texPos += texStep;
        const raw = tex[(texY << 6) | texX];
        if ((raw >>> 24) === 254) {
          buf[y * w + x] = (raw | 0xff000000) >>> 0;
          continue;
        }
        let lvl = baseFog;
        if (useDither) {
          lvl += BAYER_SHIFT[((y & 3) << 2) | xBayer];
          if (lvl < 0) lvl = 0;
          else if (lvl >= FOG_LEVELS) lvl = FOG_LEVELS - 1;
        }
        buf[y * w + x] = this.shadeColor(raw, lvl);
      }
    }

    // 3. Proyección de Sprites + Haz vertical de baliza
    this.renderSprites(
      player,
      dirX,
      dirY,
      planeX,
      planeY,
      horizon,
      flashBoost,
      enemies,
      pickups,
      weaponState.grenadesPool,
      weaponState.rocketsPool,
      props,
      acidPool,
      ally,
      beacon
    );

    // 4. Marcadores de bombardeo, explosiones 3D en mundo, trazadoras, partículas y anomalías
    this.renderBombMarkers(dt, player, dirX, dirY, planeX, planeY, horizon);
    this.renderExplosions(dt, player, dirX, dirY, planeX, planeY, horizon);
    if (this.enableParticles) {
      this.renderTracersAndParticles(dt);
      if (this.weather !== 'clear') {
        this.renderWeather(dt);
      }
    }

    // 5. Arma en primer plano
    this.renderWeapon(weaponState, player);

    // 6. Minimapa táctico 32x32 en el framebuffer
    this.markExplored(player.x, player.y);
    if (this.showMinimap) {
      this.renderMinimap(grid, player, ally, beacon, enemies);
    }

    // 7. Post-procesado ligero: aberración cromática 1px y Scanlines CRT
    if (this.enableParticles && this.chromaticFrames > 0) {
      this.chromaticFrames--;
      for (let y = 0; y < h; y++) {
        const row = y * w;
        for (let x = w - 1; x >= 1; x--) {
          const cur = buf[row + x];
          const prev = buf[row + x - 1];
          buf[row + x] = (0xff000000 | (prev & 0x00ff0000) | (cur & 0x0000ff00) | (prev & 0x000000ff)) >>> 0;
        }
      }
    }

    if (this.enableCrt) {
      for (let y = 1; y < h; y += 2) {
        const row = y * w;
        for (let x = 0; x < w; x++) {
          const c = buf[row + x];
          const r = ((c & 0xff) * 3) >> 2;
          const g = (((c >>> 8) & 0xff) * 3) >> 2;
          const b = (((c >>> 16) & 0xff) * 3) >> 2;
          buf[row + x] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
        }
      }
    }

    this.ctx.putImageData(this.imageData, 0, 0);

    if (this.allyDraw.visible && this.allyDraw.dist < this.zBuffer[this.allyDraw.screenX]) {
      const sx = this.allyDraw.screenX;
      const ty = Math.max(12, this.allyDraw.topY - 4);
      this.ctx.fillStyle = '#38bdf8';
      this.ctx.fillText(this.allyDraw.name, sx, ty - 4);
      this.ctx.fillStyle = 'rgba(0,0,0,0.7)';
      this.ctx.fillRect(sx - 8, ty - 2, 16, 2);
      this.ctx.fillStyle = '#38bdf8';
      this.ctx.fillRect(sx - 8, ty - 2, Math.max(1, Math.round(16 * this.allyDraw.ratio)), 2);
    }

    // Arco direccional de daño (4px) alrededor de la retícula
    if (this.damageArc.timer > 0) {
      this.damageArc.timer = Math.max(0, this.damageArc.timer - dt);
      const a = this.damageArc.angle - Math.PI * 0.5;
      this.ctx.save();
      this.ctx.strokeStyle = 'rgba(239, 68, 68, 0.88)';
      this.ctx.lineWidth = 3;
      this.ctx.beginPath();
      this.ctx.arc(w >> 1, h >> 1, 22, a - 0.55, a + 0.55);
      this.ctx.stroke();
      this.ctx.restore();
    }

    // Telemetría F3
    if (this.showDebug && this.debugInfo) {
      this.ctx.save();
      this.ctx.textAlign = 'left';
      this.ctx.fillStyle = 'rgba(0,0,0,0.65)';
      this.ctx.fillRect(4, 24, w - 8, 12);
      this.ctx.fillStyle = '#22c55e';
      this.ctx.fillText(this.debugInfo, 8, 33);
      this.ctx.restore();
    }
  }

  renderTracersAndParticles(dt) {
    const w = this.width;
    const h = this.height;
    const buf = this.buf32;

    for (let i = 0; i < MAX_TRACERS; i++) {
      const tr = this.tracers[i];
      if (!tr.active) continue;
      tr.life -= dt;
      if (tr.life <= 0) {
        tr.active = false;
        continue;
      }
      const steps = 16;
      for (let s = 2; s <= steps; s++) {
        const t = s / steps;
        const px = (tr.x0 + (tr.x1 - tr.x0) * t) | 0;
        const py = (tr.y0 + (tr.y1 - tr.y0) * t) | 0;
        if (px >= 0 && px < w && py >= 0 && py < h) {
          buf[py * w + px] = s > 10 ? 0xff99f6ff : 0xff44ccff;
        }
      }
    }

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.vy += 260 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const px = p.x | 0;
      const py = p.y | 0;
      if (px >= 0 && px < w - 1 && py >= 0 && py < h - 1) {
        buf[py * w + px] = p.color;
        buf[py * w + px + 1] = p.color;
        buf[(py + 1) * w + px] = p.color;
      }
    }
  }

  renderSprites(
    player, dirX, dirY, planeX, planeY, horizon, flashBoost,
    enemies, pickups, grenades, rockets, props, acidPool, ally, beacon
  ) {
    const w = this.width;
    const h = this.height;
    const buf = this.buf32;
    const maxDepth = this.maxDepth;
    const zoomScale = BASE_FOV_TAN / Math.tan(player.fov * 0.5);

    this.allyDraw.visible = false;

    let count = 0;
    const eLen = enemies.length;
    const pLen = pickups.length;
    const gLen = grenades.length;
    const rLen = rockets.length;
    const prLen = props.length;
    const aLen = acidPool.length;

    const pOffset = eLen;
    const gOffset = pOffset + pLen;
    const rOffset = gOffset + gLen;
    const propOffset = rOffset + rLen;
    const acidOffset = propOffset + prLen;
    const allyIdx = acidOffset + aLen;
    const beaconIdx = allyIdx + 1;

    for (let i = 0; i < eLen && count < MAX_SPRITES; i++) {
      const e = enemies[i];
      if (!e.active || e.state === 'dead') continue;
      const dSq = toroidalDistSq(player.x, player.y, e.x, e.y);
      if (dSq >= maxDepth * maxDepth) continue;
      this.spriteIndices[count] = i;
      this.spriteDistSq[count] = dSq;
      count++;
    }

    for (let i = 0; i < pLen && count < MAX_SPRITES; i++) {
      const p = pickups[i];
      if (!p.active) continue;
      const dSq = toroidalDistSq(player.x, player.y, p.x, p.y);
      if (dSq >= maxDepth * maxDepth) continue;
      this.spriteIndices[count] = pOffset + i;
      this.spriteDistSq[count] = dSq;
      count++;
    }

    for (let i = 0; i < gLen && count < MAX_SPRITES; i++) {
      const g = grenades[i];
      if (!g.active) continue;
      const dSq = toroidalDistSq(player.x, player.y, g.x, g.y);
      if (dSq >= maxDepth * maxDepth) continue;
      this.spriteIndices[count] = gOffset + i;
      this.spriteDistSq[count] = dSq;
      count++;
    }

    for (let i = 0; i < rLen && count < MAX_SPRITES; i++) {
      const rk = rockets[i];
      if (!rk.active) continue;
      const dSq = toroidalDistSq(player.x, player.y, rk.x, rk.y);
      if (dSq >= maxDepth * maxDepth) continue;
      this.spriteIndices[count] = rOffset + i;
      this.spriteDistSq[count] = dSq;
      count++;
    }

    for (let i = 0; i < prLen && count < MAX_SPRITES; i++) {
      const pr = props[i];
      if (!pr.active || (!this.enableParticles && pr.type !== 'barrel')) continue;
      const dSq = toroidalDistSq(player.x, player.y, pr.x, pr.y);
      if (dSq >= maxDepth * maxDepth) continue;
      this.spriteIndices[count] = propOffset + i;
      this.spriteDistSq[count] = dSq;
      count++;
    }

    for (let i = 0; i < aLen && count < MAX_SPRITES; i++) {
      const ac = acidPool[i];
      if (!ac.active) continue;
      const dSq = toroidalDistSq(player.x, player.y, ac.x, ac.y);
      if (dSq >= maxDepth * maxDepth) continue;
      this.spriteIndices[count] = acidOffset + i;
      this.spriteDistSq[count] = dSq;
      count++;
    }

    if (ally && ally.active && count < MAX_SPRITES) {
      const dSq = toroidalDistSq(player.x, player.y, ally.x, ally.y);
      if (dSq < maxDepth * maxDepth) {
        this.spriteIndices[count] = allyIdx;
        this.spriteDistSq[count] = dSq;
        count++;
      }
    }

    if (beacon && beacon.active && count < MAX_SPRITES) {
      const dSq = toroidalDistSq(player.x, player.y, beacon.x, beacon.y);
      if (dSq < (maxDepth + 4) * (maxDepth + 4)) {
        this.spriteIndices[count] = beaconIdx;
        this.spriteDistSq[count] = dSq;
        count++;
      }
    }

    for (let i = 1; i < count; i++) {
      const idx = this.spriteIndices[i];
      const dist = this.spriteDistSq[i];
      let j = i - 1;
      while (j >= 0 && this.spriteDistSq[j] < dist) {
        this.spriteIndices[j + 1] = this.spriteIndices[j];
        this.spriteDistSq[j + 1] = this.spriteDistSq[j];
        j--;
      }
      this.spriteIndices[j + 1] = idx;
      this.spriteDistSq[j + 1] = dist;
    }

    const invDet = 1.0 / (planeX * dirY - dirX * planeY);

    for (let i = 0; i < count; i++) {
      const rawIdx = this.spriteIndices[i];
      const isEnemy = rawIdx < pOffset;
      const isPickup = rawIdx >= pOffset && rawIdx < gOffset;
      const isGrenade = rawIdx >= gOffset && rawIdx < rOffset;
      const isRocket = rawIdx >= rOffset && rawIdx < propOffset;
      const isProp = rawIdx >= propOffset && rawIdx < acidOffset;
      const isAcid = rawIdx >= acidOffset && rawIdx < allyIdx;
      const isAlly = rawIdx === allyIdx;
      const isBeacon = rawIdx === beaconIdx;

      const ent = isEnemy
        ? enemies[rawIdx]
        : isPickup
          ? pickups[rawIdx - pOffset]
          : isGrenade
            ? grenades[rawIdx - gOffset]
            : isRocket
              ? rockets[rawIdx - rOffset]
              : isProp
                ? props[rawIdx - propOffset]
                : isAcid
                  ? acidPool[rawIdx - acidOffset]
                  : isAlly
                    ? ally
                    : beacon;

      const dx = toroidalDelta(player.x, ent.x);
      const dy = toroidalDelta(player.y, ent.y);

      const transformX = invDet * (dirY * dx - dirX * dy);
      const transformY = invDet * (-planeY * dx + planeX * dy);

      if (transformY <= 0.18 || transformY >= (isBeacon ? maxDepth + 4 : maxDepth)) continue;

      const spriteScreenX = ((w * 0.5) * (1 + transformX / transformY)) | 0;
      const bossScale = isEnemy && ent.type === 'boss' ? 1.25 : 1.0;
      const spriteHeight = Math.abs((((h * zoomScale) / transformY) * bossScale) | 0);
      const spriteWidth = spriteHeight;

      const hoverOffset = isEnemy && ent.type === 'flyer'
        ? getFlyerHoverOffset(ent, spriteHeight)
        : 0;
      const rawStartY = ((-spriteHeight) >> 1) + horizon + hoverOffset;
      const rawEndY = (spriteHeight >> 1) + horizon + hoverOffset;

      if (isEnemy) {
        ent.screenY0 = rawStartY;
        ent.screenY1 = rawEndY;
      } else if (isAlly && spriteScreenX >= 0 && spriteScreenX < w) {
        this.allyDraw.visible = true;
        this.allyDraw.name = ally.name || 'KENNY';
        this.allyDraw.screenX = spriteScreenX;
        this.allyDraw.topY = rawStartY;
        this.allyDraw.dist = transformY;
        this.allyDraw.ratio = Math.max(0, ally.timer / ally.maxTimer);
      }

      // Haz vertical brillante para la Baliza de suministros
      if (isBeacon && spriteScreenX >= 1 && spriteScreenX < w - 1 && transformY < this.zBuffer[spriteScreenX]) {
        const beamTop = 0;
        const beamBot = Math.min(h - 1, rawEndY);
        for (let by = beamTop; by <= beamBot; by++) {
          buf[by * w + spriteScreenX] = 0xfff8cf38;
        }
      }

      const drawStartY = rawStartY < 0 ? 0 : rawStartY;
      const drawEndY = rawEndY >= h ? h - 1 : rawEndY;

      let drawStartX = (-spriteWidth >> 1) + spriteScreenX;
      let drawEndX = (spriteWidth >> 1) + spriteScreenX;
      if (drawStartX < 0) drawStartX = 0;
      if (drawEndX >= w) drawEndX = w - 1;

      const tex = isEnemy
        ? (ent.type === 'boss' ? this.assets.sprites.shadow : (this.assets.sprites[ent.type] || this.assets.sprites.walker))
        : isBeacon
          ? this.assets.sprites.beacon
          : isAlly
            ? this.assets.sprites.kenny
            : isAcid
              ? this.assets.sprites.acid
              : isGrenade
                ? this.assets.sprites.grenade
                : isRocket
                  ? this.assets.sprites.rocket
                  : isPickup
                    ? (ent.type === 'medkit' ? this.assets.sprites.medkit : this.assets.sprites.ammo)
                    : (this.assets.sprites[ent.type] || this.assets.sprites.crate);

      const fogLvl = this.getFogLevel(transformY, flashBoost);
      const hitFlash = isEnemy && ent.hitFlashTimer > 0;
      const isBurning = isEnemy && ent.burnTimer > 0;

      if (isBurning && this.enableParticles && spriteScreenX >= 0 && spriteScreenX < w && Math.random() < 0.08) {
        this.spawnFireSpark(spriteScreenX, Math.max(4, rawStartY + (spriteHeight >> 2)));
      }

      for (let stripe = drawStartX; stripe <= drawEndX; stripe++) {
        if (transformY >= this.zBuffer[stripe]) continue;

        const texX = (((stripe - ((-spriteWidth >> 1) + spriteScreenX)) * TEX_SIZE) / spriteWidth) | 0;
        if (texX < 0 || texX >= TEX_SIZE) continue;

        for (let y = drawStartY; y <= drawEndY; y++) {
          const d = y - rawStartY;
          const texY = ((d * TEX_SIZE) / spriteHeight) | 0;
          if (texY < 0 || texY >= TEX_SIZE) continue;

          const pixel = tex[(texY << 6) | texX];
          const alpha = pixel >>> 24;
          if (alpha === 0) continue;

          if (hitFlash) {
            buf[y * w + stripe] = 0xff3333ff;
          } else if (isBurning && ((Math.floor(this.pulseTime * 14) + texX + texY) & 7) === 0) {
            buf[y * w + stripe] = 0xff1673f9;
          } else if (alpha === 254) {
            buf[y * w + stripe] = (pixel | 0xff000000) >>> 0;
          } else if (isBurning) {
            const tinted = this.shadeColor(pixel, fogLvl);
            const br = Math.min(255, (tinted & 0xff) + 75);
            const bg = Math.min(255, ((tinted >>> 8) & 0xff) + 25);
            buf[y * w + stripe] = (0xff000000 | (tinted & 0x00ff0000) | (bg << 8) | br) >>> 0;
          } else if (isEnemy && ent.type === 'boss') {
            const tinted = this.shadeColor(pixel, fogLvl);
            const br = Math.min(255, (tinted & 0xff) + 45);
            buf[y * w + stripe] = (0xff000000 | (tinted & 0x00ffff00) | br) >>> 0;
          } else {
            buf[y * w + stripe] = this.shadeColor(pixel, fogLvl);
          }
        }
      }
    }
  }

  renderWeapon(weaponState, player) {
    const w = this.width;
    const h = this.height;
    const buf = this.buf32;

    const isKnife = weaponState.current === 'knife';
    const isSniperAds = weaponState.current === 'sniper' && player.adsEase > 0.72;
    const tex = this.assets.weapons[weaponState.current] || this.assets.weapons.deagle;

    if (isSniperAds) {
      const cx = w >> 1;
      const cy = h >> 1;
      const rSq = (h * 0.38) * (h * 0.38);
      for (let y = 0; y < h; y++) {
        const dy = y - cy;
        const row = y * w;
        for (let x = 0; x < w; x++) {
          const dx = x - cx;
          if (dx * dx + dy * dy > rSq) {
            buf[row + x] = 0xff050507;
          } else if (x === cx || y === cy) {
            buf[row + x] = 0xff111111;
          }
        }
      }
      return;
    }

    const ease = player.adsEase;
    const baseOffsetX = isKnife
      ? (w >> 1) - (WEAPON_W >> 1) + 28
      : Math.round((w >> 1) - (WEAPON_W >> 1) + 34 * (1 - ease));

    const bobX = Math.round(Math.sin(player.bobPhase) * 3 * (1 - ease * 0.85));
    const bobY = Math.round(Math.abs(Math.cos(player.bobPhase)) * 3 * (1 - ease * 0.85));

    const recoilY = Math.round(weaponState.recoilOffset * 14);
    const adsLiftY = isKnife ? 0 : Math.round(ease * 6);
    const slashX = isKnife
      ? Math.round(-weaponState.slashProgress * (weaponState.heavySlash ? 24 : 34))
      : 0;
    const slashY = isKnife
      ? Math.round(weaponState.slashProgress * (weaponState.heavySlash ? -22 : 10))
      : 0;

    const startX = baseOffsetX + bobX + slashX;
    const startY = h - WEAPON_H + 4 + bobY + recoilY + slashY - adsLiftY;

    for (let sy = 0; sy < WEAPON_H; sy++) {
      const dy = startY + sy;
      if (dy < 0 || dy >= h) continue;
      const rowDest = dy * w;
      const rowSrc = sy * WEAPON_W;
      for (let sx = 0; sx < WEAPON_W; sx++) {
        const dx = startX + sx;
        if (dx < 0 || dx >= w) continue;
        const pixel = tex[rowSrc + sx];
        if ((pixel >>> 24) !== 0) {
          buf[rowDest + dx] = pixel;
        }
      }
    }
  }

  setWeather(type) {
    this.weather = type || 'clear';
    if (this.weather !== 'storm') this.lightningFlash = 0;
  }

  triggerLightning() {
    this.lightningFlash = 1.0;
  }

  renderWeather(dt) {
    const w = this.width;
    const h = this.height;
    const buf = this.buf32;
    const isAsh = this.weather === 'ash';
    const count = this.weather === 'storm' ? 64 : isAsh ? 40 : 44;
    const col = isAsh ? 0xff4878f8 : this.lightningFlash > 0.4 ? 0xffffffff : 0xffd8b48a;

    for (let i = 0; i < count; i++) {
      const drop = this.rainDrops[i];
      if (isAsh) {
        drop.y += drop.speed * 0.25 * dt;
        drop.x += Math.sin(this.pulseTime * 2 + i) * 0.08 * dt;
      } else {
        drop.y += drop.speed * dt;
        drop.x -= drop.speed * 0.22 * dt;
      }
      if (drop.y >= 1) {
        drop.y -= 1;
        drop.x = Math.random();
      }
      if (drop.x < 0) drop.x += 1;
      else if (drop.x >= 1) drop.x -= 1;

      const px = (drop.x * w) | 0;
      const py = (drop.y * h) | 0;
      if (isAsh) {
        if (px >= 0 && px < w && py >= 0 && py < h) buf[py * w + px] = col;
      } else {
        for (let k = 0; k < 3; k++) {
          const rx = px - k;
          const ry = py + k * 2;
          if (rx >= 0 && rx < w && ry >= 0 && ry < h) {
            buf[ry * w + rx] = col;
          }
        }
      }
    }
  }

  renderExplosions(dt, player, dirX, dirY, planeX, planeY, horizon) {
    const w = this.width;
    const h = this.height;
    const buf = this.buf32;
    const zoomScale = BASE_FOV_TAN / Math.tan(player.fov * 0.5);
    const invDet = 1.0 / (planeX * dirY - dirX * planeY);

    for (let i = 0; i < this.explosions.length; i++) {
      const ex = this.explosions[i];
      if (!ex.active) continue;
      ex.timer -= dt;
      if (ex.timer <= 0) {
        ex.active = false;
        continue;
      }
      const dx = toroidalDelta(player.x, ex.x);
      const dy = toroidalDelta(player.y, ex.y);
      const transformX = invDet * (dirY * dx - dirX * dy);
      const transformY = invDet * (-planeY * dx + planeX * dy);
      if (transformY <= 0.25 || transformY >= this.maxDepth + 3) continue;

      const prog = 1 - ex.timer / ex.maxTimer;
      const grow = 0.45 + prog * 1.15;
      const screenX = ((w * 0.5) * (1 + transformX / transformY)) | 0;
      const radPx = Math.max(4, Math.min(h, (((h * zoomScale) / transformY) * 0.42 * grow) | 0));
      const rSq = radPx * radPx;

      const x0 = Math.max(0, screenX - radPx);
      const x1 = Math.min(w - 1, screenX + radPx);
      const y0 = Math.max(0, horizon - radPx);
      const y1 = Math.min(h - 1, horizon + radPx);

      for (let sx = x0; sx <= x1; sx++) {
        if (transformY >= this.zBuffer[sx]) continue;
        const ddx = sx - screenX;
        const dxSq = ddx * ddx;
        for (let sy = y0; sy <= y1; sy++) {
          const ddy = sy - horizon;
          const distSq = dxSq + ddy * ddy;
          if (distSq > rSq) continue;
          const ratio = distSq / rSq;
          const col = ex.isEmp
            ? (ratio < 0.28 ? 0xfffef2e0 : ratio < 0.65 ? 0xfff8bd38 : 0xffc78402)
            : (ratio < 0.28 ? 0xff9ef8ff : ratio < 0.65 ? 0xff2888ff : 0xff1828e8);
          buf[sy * w + sx] = col;
        }
      }
    }
  }

  spawnFireSpark(sx, sy) {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) {
        p.active = true;
        p.x = sx + (Math.random() - 0.5) * 6;
        p.y = sy + (Math.random() - 0.5) * 6;
        p.vx = (Math.random() - 0.5) * 18;
        p.vy = -24 - Math.random() * 26;
        p.life = 0.22 + Math.random() * 0.14;
        p.color = Math.random() < 0.5 ? 0xff1673f9 : 0xff28b8ff;
        return;
      }
    }
  }

  renderBombMarkers(dt, player, dirX, dirY, planeX, planeY, horizon) {
    const w = this.width;
    const h = this.height;
    const buf = this.buf32;
    const zoomScale = BASE_FOV_TAN / Math.tan(player.fov * 0.5);
    const invDet = 1.0 / (planeX * dirY - dirX * planeY);
    const blink = (Math.floor(this.pulseTime * 12) & 1) === 0;

    for (let i = 0; i < this.bombMarkers.length; i++) {
      const bm = this.bombMarkers[i];
      if (!bm.active) continue;
      bm.timer -= dt;
      if (bm.timer <= 0) {
        bm.active = false;
        continue;
      }
      const dx = toroidalDelta(player.x, bm.x);
      const dy = toroidalDelta(player.y, bm.y);
      const transformX = invDet * (dirY * dx - dirX * dy);
      const transformY = invDet * (-planeY * dx + planeX * dy);
      if (transformY <= 0.2 || transformY >= this.maxDepth + 4) continue;

      const screenX = ((w * 0.5) * (1 + transformX / transformY)) | 0;
      if (screenX < 1 || screenX >= w - 1 || transformY >= this.zBuffer[screenX]) continue;

      const prog = Math.max(0, Math.min(1, 1 - bm.timer / bm.maxTimer));
      const groundY = Math.min(h - 2, horizon + ((((h * zoomScale) / transformY) * 0.45) | 0));
      const beamCol = blink ? 0xff2a2aff : 0xff1673f9;
      for (let by = 0; by <= groundY; by += 2) {
        buf[by * w + screenX] = beamCol;
      }
      // Proyectil cayendo hacia el marcador
      const bombY = Math.max(1, Math.min(groundY, (groundY * prog) | 0));
      for (let oy = -2; oy <= 2; oy++) {
        const py = bombY + oy;
        if (py >= 0 && py < h) {
          buf[py * w + screenX] = 0xff9ef8ff;
          buf[py * w + screenX - 1] = 0xff1673f9;
          buf[py * w + screenX + 1] = 0xff1673f9;
        }
      }
    }
  }

  renderMinimap(grid, player, ally, beacon, enemies = null) {
    const w = this.width;
    const h = this.height;
    const buf = this.buf32;
    const size = 46;
    const half = 23;
    const ox = 6;
    const oy = 32;
    if (ox + size + 2 >= w || oy + size + 2 >= h) return;

    const px = Math.floor(player.x);
    const py = Math.floor(player.y);
    const blink = (Math.floor(this.pulseTime * 5) & 1) === 0;

    for (let my = 0; my < size; my++) {
      const wy = (py + my - half) & MAP_MASK;
      const screenRow = (oy + my) * w + ox;
      for (let mx = 0; mx < size; mx++) {
        const wx = (px + mx - half) & MAP_MASK;
        const explored = (this.exploredBits[(wy << 3) | (wx >> 3)] & (1 << (wx & 7))) !== 0;
        if (!explored) {
          buf[screenRow + mx] = 0xff08090c;
          continue;
        }
        const cell = grid[(wy << 6) | wx];
        if (cell === 5) buf[screenRow + mx] = 0xfff8cf38;
        else if (cell === 4) buf[screenRow + mx] = 0xff2266aa;
        else if (cell > 0) buf[screenRow + mx] = 0xff646c78;
        else buf[screenRow + mx] = 0xff161a22;
      }
    }

    // Puntos de Baliza, KENNY, Zombies y Jugador
    if (beacon && beacon.active && blink) {
      const bx = (Math.round(toroidalDelta(player.x, beacon.x)) + half) | 0;
      const by = (Math.round(toroidalDelta(player.y, beacon.y)) + half) | 0;
      if (bx >= 0 && bx < size && by >= 0 && by < size) {
        buf[(oy + by) * w + ox + bx] = 0xff38d8f8;
      }
    }
    if (ally && ally.active) {
      const ax = (Math.round(toroidalDelta(player.x, ally.x)) + half) | 0;
      const ay = (Math.round(toroidalDelta(player.y, ally.y)) + half) | 0;
      if (ax >= 0 && ax < size && ay >= 0 && ay < size) {
        buf[(oy + ay) * w + ox + ax] = 0xfff89838;
      }
    }
    if (enemies) {
      let activeCount = 0;
      for (let i = 0; i < enemies.length; i++) {
        if (enemies[i].active) activeCount++;
      }
      const fewLeft = activeCount > 0 && activeCount <= 3;
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (!e.active) continue;
        const rdx = Math.round(toroidalDelta(player.x, e.x));
        const rdy = Math.round(toroidalDelta(player.y, e.y));
        if (!fewLeft && (Math.abs(rdx) >= half || Math.abs(rdy) >= half)) continue;
        if (fewLeft && !blink) continue;
        const ex = Math.max(0, Math.min(size - 1, rdx + half)) | 0;
        const ey = Math.max(0, Math.min(size - 1, rdy + half)) | 0;
        buf[(oy + ey) * w + ox + ex] = 0xff481de1;
      }
    }
    if (blink) {
      for (let i = 0; i < this.bombMarkers.length; i++) {
        const bm = this.bombMarkers[i];
        if (!bm.active) continue;
        const bx = (Math.round(toroidalDelta(player.x, bm.x)) + half) | 0;
        const by = (Math.round(toroidalDelta(player.y, bm.y)) + half) | 0;
        if (bx >= 0 && bx < size && by >= 0 && by < size) {
          buf[(oy + by) * w + ox + bx] = 0xff38d8ff;
        }
      }
    }
    buf[(oy + half) * w + ox + half] = 0xffffffff;
  }
}
