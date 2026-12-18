/**
 * Jugador: movimiento WASD, colisión circular con wall sliding toroidal,
 * rotación yaw + pitch (Y-shearing) con Pointer Lock y ADS (zoom).
 */

import { getCell, getSector, wrapCoord } from './map.js';

const BASE_FOV = (66 * Math.PI) / 180;
const ADS_FOV = (44 * Math.PI) / 180;
const SNIPER_ADS_FOV = (24 * Math.PI) / 180;
const MAX_PITCH = 0.27; // +/- 54 px en 320x200

export class Player {
  constructor() {
    this.reset();
  }

  reset() {
    this.x = 32.5;
    this.y = 32.5;
    this.angle = 0;
    this.pitch = 0;
    this.recoilPitch = 0;
    this.recoilAutoLeft = 0;
    this.recoilRecoverDelay = 0;
    this.recoilScale = 1.0;
    this.fov = BASE_FOV;
    this.ads = false;
    this.adsBlend = 0;
    this.adsEase = 0;
    this.hp = 100;
    this.maxHp = 100;
    this.stamina = 100;
    this.maxStamina = 100;
    this.exhausted = false;
    this.isSprinting = false;
    this.radius = 0.24;
    this.speed = 4.1;
    this.speedMul = 1.0;
    this.staminaRegenMul = 1.0;
    this.vampOnHead = 0;
    this.overhealUnlocked = false;
    this.hazardResistMul = 1.0;
    this.regenLowHp = false;
    this.sensitivity = 0.0024;
    this.bobPhase = 0;
    this.hurtTimer = 0;
  }

  getHealCap() {
    return this.overhealUnlocked ? this.maxHp * 2 : this.maxHp;
  }

  heal(amount) {
    this.hp = Math.min(this.getHealCap(), this.hp + amount);
  }

  /**
   * Comprueba si un círculo centrado en (cx, cy) choca con alguna celda sólida.
   */
  collides(grid, cx, cy) {
    const r = this.radius;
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

  /**
   * Añade retroceso híbrido (empuje vertical + ligero desvío horizontal).
   */
  addRecoil(pitchAmount, yawJitter = 0, isTouch = false) {
    const mult = this.recoilScale * (this.ads ? 0.52 : 1.0);
    const pKick = pitchAmount * mult;
    this.recoilPitch = Math.min(0.20, this.recoilPitch + pKick);
    this.recoilAutoLeft = Math.min(0.16, this.recoilAutoLeft + pKick * 0.82);
    this.recoilRecoverDelay = 0.24;
    if (yawJitter > 0) {
      const yScale = isTouch ? 0.6 : 1.0;
      this.angle += (Math.random() - 0.5) * yawJitter * mult * yScale;
    }
  }

  /**
   * Aplica movimiento del ratón escalado por ADS y resta compensación manual del retroceso.
   */
  applyMouseDelta(dx, dy) {
    const sens = this.sensitivity * (1 - this.adsBlend * 0.42);
    this.angle += dx * sens;

    let pitchDelta = -dy * sens * 0.45;
    // Si el jugador compensa hacia abajo durante una ráfaga, descontarlo del recoilPitch
    if (pitchDelta < 0 && this.recoilPitch > 0) {
      const absorb = Math.min(this.recoilPitch, -pitchDelta);
      this.recoilPitch -= absorb;
      this.recoilAutoLeft = Math.max(0, this.recoilAutoLeft - absorb);
      pitchDelta += absorb;
    }

    this.pitch += pitchDelta;
    if (this.pitch > MAX_PITCH) this.pitch = MAX_PITCH;
    else if (this.pitch < -MAX_PITCH) this.pitch = -MAX_PITCH;
  }

  update(dt, keys, grid, currentWeapon = 'deagle', touchMove = null, isTouch = false) {
    if (this.hurtTimer > 0) {
      this.hurtTimer -= dt;
    }
    if (this.regenLowHp && this.hp > 0 && this.hp < 40) {
      this.hp = Math.min(40, this.hp + 2.5 * dt);
    }

    // Recuperación automática parcial tras soltar el gatillo
    if (this.recoilRecoverDelay > 0) {
      this.recoilRecoverDelay -= dt;
    } else if (this.recoilAutoLeft > 0 && this.recoilPitch > 0) {
      const recStep = Math.min(this.recoilPitch, this.recoilAutoLeft, dt * (isTouch ? 0.34 : 0.24));
      this.recoilPitch -= recStep;
      this.recoilAutoLeft -= recStep;
    }

    // Interpolación suave con smoothstep para ADS (Zoom)
    const targetAds = this.ads && currentWeapon !== 'knife' ? 1 : 0;
    const rate = targetAds > this.adsBlend ? 9.5 : 11.5;
    if (this.adsBlend < targetAds) {
      this.adsBlend = Math.min(targetAds, this.adsBlend + rate * dt);
    } else if (this.adsBlend > targetAds) {
      this.adsBlend = Math.max(targetAds, this.adsBlend - rate * dt);
    }
    const t = this.adsBlend;
    this.adsEase = t * t * (3 - 2 * t);

    const targetFov = currentWeapon === 'sniper' ? SNIPER_ADS_FOV : ADS_FOV;
    this.fov = BASE_FOV + (targetFov - BASE_FOV) * this.adsEase;

    // Fallback de rotación por teclado (Flechas)
    const turnSpeed = 2.4 * (1 - this.adsBlend * 0.4);
    if (keys.ArrowLeft) this.angle -= turnSpeed * dt;
    if (keys.ArrowRight) this.angle += turnSpeed * dt;
    if (keys.ArrowUp) this.pitch = Math.min(MAX_PITCH, this.pitch + 0.45 * dt);
    if (keys.ArrowDown) this.pitch = Math.max(-MAX_PITCH, this.pitch - 0.45 * dt);

    // Movimiento WASD o Joystick táctil
    let forward = 0;
    let strafe = 0;
    if (keys.KeyW) forward += 1;
    if (keys.KeyS) forward -= 1;
    if (keys.KeyD) strafe += 1;
    if (keys.KeyA) strafe -= 1;

    let touchSprint = false;
    if (touchMove && (Math.abs(touchMove.x) > 0.12 || Math.abs(touchMove.y) > 0.12)) {
      strafe += touchMove.x;
      forward += touchMove.y;
      // En móvil, corre con el borde del joystick o automáticamente si salud <= 50%
      touchSprint = touchMove.sprint || this.hp <= this.maxHp * 0.5;
    }

    if (forward !== 0 || strafe !== 0) {
      const len = Math.hypot(forward, strafe);
      if (len > 1) {
        forward /= len;
        strafe /= len;
      }

      const wantsSprint = (keys.ShiftLeft || keys.ShiftRight || touchSprint) && !this.ads && !this.exhausted && this.stamina > 0;
      if (wantsSprint) {
        this.isSprinting = true;
        this.stamina -= 32 * dt;
        if (this.stamina <= 0) {
          this.stamina = 0;
          this.exhausted = true;
          this.isSprinting = false;
        }
      } else {
        this.isSprinting = false;
        this.stamina = Math.min(this.maxStamina, this.stamina + 20 * this.staminaRegenMul * dt);
        if (this.exhausted && this.stamina >= 28) this.exhausted = false;
      }

      const cos = Math.cos(this.angle);
      const sin = Math.sin(this.angle);
      const sprintMul = this.isSprinting ? 1.55 : 1;
      const inLabPuddle = getSector(this.x, this.y).index === 1 && ((Math.floor(this.x) ^ Math.floor(this.y)) & 3) === 0;
      const sectorMul = inLabPuddle ? 0.8 : 1.0;
      const curSpeed = this.speed * this.speedMul * sprintMul * sectorMul * (1 - this.adsBlend * 0.25);

      const vx = (cos * forward - sin * strafe) * curSpeed * dt;
      const vy = (sin * forward + cos * strafe) * curSpeed * dt;

      // Wall sliding independiente en X e Y con envoltura toroidal
      const nx = wrapCoord(this.x + vx);
      if (!this.collides(grid, nx, this.y)) {
        this.x = nx;
      }

      const ny = wrapCoord(this.y + vy);
      if (!this.collides(grid, this.x, ny)) {
        this.y = ny;
      }

      this.bobPhase += dt * (this.isSprinting ? 15 : 11);
    } else {
      this.isSprinting = false;
      this.stamina = Math.min(this.maxStamina, this.stamina + 22 * this.staminaRegenMul * dt);
      if (this.exhausted && this.stamina >= 28) this.exhausted = false;
      this.bobPhase = 0;
    }
  }
}
