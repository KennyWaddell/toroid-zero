/**
 * Controles táctiles multi-touch para móviles:
 * Joystick virtual izquierdo (movimiento + sprint) y arrastre derecho para apuntar.
 */

export class TouchControls {
  constructor(handlers) {
    this.layer = document.getElementById('touch-layer');
    this.joyBase = document.getElementById('touch-joy-base');
    this.joyKnob = document.getElementById('touch-joy-knob');
    this.lookZone = document.getElementById('touch-look-zone');

    this.btnFire = document.getElementById('tbtn-fire');
    this.btnAds = document.getElementById('tbtn-ads');
    this.btnReload = document.getElementById('tbtn-reload');
    this.btnGren = document.getElementById('tbtn-gren');
    this.btnNext = document.getElementById('tbtn-next');
    this.btnPause = document.getElementById('tbtn-pause');

    this.handlers = handlers;
    this.enabled = false;
    this.move = { x: 0, y: 0, sprint: false };

    this.joyTouchId = null;
    this.lookTouchId = null;
    this.lookLastX = 0;
    this.lookLastY = 0;
    this.adsToggled = false;

    this.bindEvents();
  }

  static isTouchDevice() {
    return window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window;
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    this.layer.classList.toggle('hidden', !this.enabled);
    if (!this.enabled) {
      this.resetMove();
      this.lookTouchId = null;
      this.adsToggled = false;
      this.btnAds.classList.remove('active');
    }
  }

  resetMove() {
    this.joyTouchId = null;
    this.move.x = 0;
    this.move.y = 0;
    this.move.sprint = false;
    this.joyKnob.style.transform = 'translate(0px, 0px)';
  }

  updateJoystick(touch) {
    const rect = this.joyBase.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.42;

    let dx = touch.clientX - cx;
    let dy = touch.clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }

    this.joyKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    this.move.x = dx / maxR;
    this.move.y = -dy / maxR; // arriba = forward positivo
    this.move.sprint = dist >= maxR * 0.85;
  }

  bindEvents() {
    this.joyBase.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.joyTouchId === null && e.changedTouches.length > 0) {
        const t = e.changedTouches[0];
        this.joyTouchId = t.identifier;
        this.updateJoystick(t);
      }
    }, { passive: false });

    this.joyBase.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.joyTouchId) {
          this.updateJoystick(e.changedTouches[i]);
        }
      }
    }, { passive: false });

    const endJoy = (e) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.joyTouchId) {
          this.resetMove();
        }
      }
    };
    this.joyBase.addEventListener('touchend', endJoy);
    this.joyBase.addEventListener('touchcancel', endJoy);

    this.lookZone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.lookTouchId === null && e.changedTouches.length > 0) {
        const t = e.changedTouches[0];
        this.lookTouchId = t.identifier;
        this.lookLastX = t.clientX;
        this.lookLastY = t.clientY;
      }
    }, { passive: false });

    this.lookZone.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === this.lookTouchId) {
          const dx = t.clientX - this.lookLastX;
          const dy = t.clientY - this.lookLastY;
          this.lookLastX = t.clientX;
          this.lookLastY = t.clientY;
          this.handlers.onLook(dx * 1.45, dy * 1.45);
        }
      }
    }, { passive: false });

    const endLook = (e) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.lookTouchId) {
          this.lookTouchId = null;
        }
      }
    };
    this.lookZone.addEventListener('touchend', endLook);
    this.lookZone.addEventListener('touchcancel', endLook);

    this.btnFire.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.handlers.onFireStart();
    }, { passive: false });
    const endFire = (e) => {
      e.preventDefault();
      this.handlers.onFireEnd();
    };
    this.btnFire.addEventListener('touchend', endFire, { passive: false });
    this.btnFire.addEventListener('touchcancel', endFire, { passive: false });

    this.btnAds.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.adsToggled = !this.adsToggled;
      this.btnAds.classList.toggle('active', this.adsToggled);
      this.handlers.onAdsToggle(this.adsToggled);
    }, { passive: false });

    this.btnReload.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.handlers.onReload();
    }, { passive: false });

    this.btnGren.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.handlers.onGrenade();
    }, { passive: false });

    this.btnNext.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.handlers.onNextWeapon();
    }, { passive: false });

    this.btnPause.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.handlers.onPause();
    }, { passive: false });
  }
}
