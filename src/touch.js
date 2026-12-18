/**
 * Controles táctiles multi-touch para móviles:
 * Zona izquierda ampliada con joystick flotante y arrastre derecho para apuntar.
 */

export class TouchControls {
  constructor(handlers) {
    this.layer = document.getElementById('touch-layer');
    this.moveZone = document.getElementById('touch-move-zone');
    this.joyBase = document.getElementById('touch-joy-base');
    this.joyKnob = document.getElementById('touch-joy-knob');
    this.lookZone = document.getElementById('touch-look-zone');

    this.btnFire = document.getElementById('tbtn-fire');
    this.btnAds = document.getElementById('tbtn-ads');
    this.btnReload = document.getElementById('tbtn-reload');
    this.btnGren = document.getElementById('tbtn-gren');
    this.btnGType = document.getElementById('tbtn-gtype');
    this.btnNext = document.getElementById('tbtn-next');
    this.btnAkMode = document.getElementById('tbtn-akmode');
    this.btnPause = document.getElementById('tbtn-pause');

    this.handlers = handlers;
    this.enabled = false;
    this.move = { x: 0, y: 0, sprint: false };

    this.joyTouchId = null;
    this.joyOriginX = 0;
    this.joyOriginY = 0;
    this.lookTouchId = null;
    this.lookLastX = 0;
    this.lookLastY = 0;
    this.lastLookTapTime = 0;
    this.lookMovedDist = 0;
    this.adsToggled = false;

    this.bindEvents();
  }

  static isTouchDevice() {
    const uaMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    const coarseNoHover = Boolean(window.matchMedia?.('(pointer: coarse) and (hover: none)').matches);
    return uaMobile || coarseNoHover;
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

  setGrenadeLabel(type) {
    this.btnGType.textContent = type === 'emp' ? 'PEM' : 'FRAG';
    this.btnGType.classList.toggle('active', type === 'emp');
  }

  resetMove() {
    this.joyTouchId = null;
    this.move.x = 0;
    this.move.y = 0;
    this.move.sprint = false;
    this.joyKnob.style.transform = 'translate(0px, 0px)';
    this.joyBase.style.transform = 'translate(0px, 0px)';
  }

  updateJoystick(touch) {
    const maxR = 42;
    let dx = touch.clientX - this.joyOriginX;
    let dy = touch.clientY - this.joyOriginY;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }

    this.joyKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    this.move.x = dx / maxR;
    this.move.y = -dy / maxR; // arriba = forward positivo
    this.move.sprint = dist >= maxR * 0.65;
  }

  bindEvents() {
    this.moveZone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.joyTouchId === null && e.changedTouches.length > 0) {
        const t = e.changedTouches[0];
        this.joyTouchId = t.identifier;
        const rect = this.joyBase.getBoundingClientRect();
        const defX = rect.left + rect.width * 0.5;
        const defY = rect.top + rect.height * 0.5;
        // Centrar visualmente el joystick donde tocó el pulgar
        this.joyOriginX = t.clientX;
        this.joyOriginY = t.clientY;
        this.joyBase.style.transform = `translate(${(t.clientX - defX).toFixed(1)}px, ${(t.clientY - defY).toFixed(1)}px)`;
        this.updateJoystick(t);
      }
    }, { passive: false });

    this.moveZone.addEventListener('touchmove', (e) => {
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
    this.moveZone.addEventListener('touchend', endJoy);
    this.moveZone.addEventListener('touchcancel', endJoy);

    this.lookZone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this.lookTouchId === null && e.changedTouches.length > 0) {
        const t = e.changedTouches[0];
        this.lookTouchId = t.identifier;
        this.lookLastX = t.clientX;
        this.lookLastY = t.clientY;
        this.lookMovedDist = 0;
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
          this.lookMovedDist += Math.hypot(dx, dy);
          this.handlers.onLook(dx * 1.45, dy * 1.45);
        }
      }
    }, { passive: false });

    const endLook = (e) => {
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === this.lookTouchId) {
          this.lookTouchId = null;
          if (e.type === 'touchend' && this.lookMovedDist < 14) {
            const now = performance.now();
            if (now - this.lastLookTapTime < 280) {
              this.lastLookTapTime = 0;
              this.adsToggled = !this.adsToggled;
              this.btnAds.classList.toggle('active', this.adsToggled);
              this.handlers.onAdsToggle(this.adsToggled);
            } else {
              this.lastLookTapTime = now;
            }
          }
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

    this.btnGType.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.handlers.onToggleGrenadeType();
    }, { passive: false });

    this.btnNext.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.handlers.onNextWeapon();
    }, { passive: false });

    this.btnAkMode.addEventListener('touchstart', (e) => {
      e.preventDefault();
      this.handlers.onToggleAkMode();
    }, { passive: false });

    if (this.btnPause) {
      this.btnPause.addEventListener('touchstart', (e) => {
        e.preventDefault();
        this.handlers.onPause();
      }, { passive: false });
    }
  }
}
