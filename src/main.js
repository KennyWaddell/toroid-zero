/**
 * Bucle principal, modos de juego, ajustes de rendimiento, mejoras por oleada,
 * granadas cocinables, skins/estadísticas en localStorage y aliado KENNY.
 */

import { generateMap, getCell, getSector, toroidalDelta, wrapCoord } from './map.js';
import { applyWeaponSkin, createAssets } from './assets.js';
import { DEFAULT_MAX_DEPTH, Renderer } from './renderer.js';
import { Player } from './player.js';
import { SLOT_ORDER, WeaponSystem } from './weapons.js';
import { EnemyManager } from './enemies.js';
import { AudioEngine } from './audio.js';
import { TouchControls } from './touch.js';
import { applyStaticI18n, getLang, setLang, t } from './i18n.js';

const BEST_SCORE_KEY = 'toroid_zero_best_score_v1';
const SETTINGS_KEY = 'toroid_zero_settings_v1';
const STATS_KEY = 'toroid_zero_stats_v1';
const TOP5_KEY = 'toroid_zero_top5_v1';

const container = document.getElementById('game-container');
const canvas = document.getElementById('game');
const vignetteEl = document.getElementById('damage-vignette');
const crosshairEl = document.getElementById('crosshair');
const reloadHudEl = document.getElementById('reload-hud');
const reloadFillEl = document.getElementById('reload-fill');
const reloadLabelEl = document.getElementById('reload-label');
const hitMarkerEl = document.getElementById('hit-marker');
const hitCalloutEl = document.getElementById('hit-callout');
const streakBannerEl = document.getElementById('streak-banner');

const hudSector = document.getElementById('hud-sector');
const hudWave = document.getElementById('hud-wave');
const hudEnemies = document.getElementById('hud-enemies');
const hudKills = document.getElementById('hud-kills');
const hudScore = document.getElementById('hud-score');
const hudFps = document.getElementById('hud-fps');
const hudHealth = document.getElementById('hud-health');
const hudHealthBar = document.getElementById('hud-health-bar');
const hudStaminaBar = document.getElementById('hud-stamina-bar');
const hudGrenades = document.getElementById('hud-grenades');
const hudFireMode = document.getElementById('hud-fire-mode');
const hudWeaponName = document.getElementById('hud-weapon-name');
const hudAmmo = document.getElementById('hud-ammo');
const hudWeaponBox = document.getElementById('hud-weapon-box');
const hudReloadBadge = document.getElementById('hud-reload-badge');
const slot1El = document.getElementById('slot-1');
const slot2El = document.getElementById('slot-2');
const slot3El = document.getElementById('slot-3');
const slot4El = document.getElementById('slot-4');
const slot5El = document.getElementById('slot-5');
const slot6El = document.getElementById('slot-6');
const APP_VERSION = 'v1.5.0';

const btnSettings = document.getElementById('btn-settings');
const btnMusic = document.getElementById('btn-music');
const btnFullscreen = document.getElementById('btn-fullscreen');

const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlaySubtitle = document.getElementById('overlay-subtitle');
const overlayStats = document.getElementById('overlay-stats');
const finalWave = document.getElementById('final-wave');
const finalScore = document.getElementById('final-score');
const finalKills = document.getElementById('final-kills');
const finalHeadshots = document.getElementById('final-headshots');
const finalAccuracy = document.getElementById('final-accuracy');
const finalBest = document.getElementById('final-best');
const finalTop3 = document.getElementById('final-top3');
const finalCause = document.getElementById('final-cause');
const statCauseRow = document.getElementById('stat-cause-row');
const btnStart = document.getElementById('btn-start');
const btnRestart = document.getElementById('btn-restart');
const btnInstallPwa = document.getElementById('btn-install-pwa');
const btnOpenSettings = document.getElementById('btn-open-settings');
const btnLang = document.getElementById('btn-lang');
const appVersionEl = document.getElementById('app-version');
const modeButtons = document.querySelectorAll('.mode-btn');
const modeConfirmEl = document.getElementById('mode-confirm');
const modeConfirmTextEl = document.getElementById('mode-confirm-text');
const btnModeYes = document.getElementById('btn-mode-yes');
const btnModeNo = document.getElementById('btn-mode-no');

const settingsModal = document.getElementById('settings-modal');
const optResolution = document.getElementById('opt-resolution');
const optFloor = document.getElementById('opt-floor');
const optDither = document.getElementById('opt-dither');
const optParticles = document.getElementById('opt-particles');
const optCrt = document.getElementById('opt-crt');
const optTouch = document.getElementById('opt-touch');
const optAutofire = document.getElementById('opt-autofire');
const optVibrate = document.getElementById('opt-vibrate');
const rowTouch = document.getElementById('row-touch');
const rowAutofire = document.getElementById('row-autofire');
const rowVibrate = document.getElementById('row-vibrate');
const optSens = document.getElementById('opt-sens');
const optVolume = document.getElementById('opt-volume');
const optSkin = document.getElementById('opt-skin');
const skinStatusEl = document.getElementById('skin-status');
const btnPresetPotato = document.getElementById('btn-preset-potato');
const btnUpdatePwa = document.getElementById('btn-update-pwa');
const btnCloseSettings = document.getElementById('btn-close-settings');

const upgradeModal = document.getElementById('upgrade-modal');
const upgradeButtons = document.querySelectorAll('.upgrade-btn');

let grid = generateMap(1337);
const assets = createAssets();
const renderer = new Renderer(canvas, assets);
const player = new Player();
const weapons = new WeaponSystem();
const enemyMgr = new EnemyManager();
const audio = new AudioEngine();
const touchCtrl = new TouchControls({
  onLook: (dx, dy) => {
    if (isRunning) player.applyMouseDelta(dx, dy);
  },
  onFireStart: () => {
    if (!isRunning) return;
    isFiringHeld = true;
    handleFire();
  },
  onFireEnd: () => {
    isFiringHeld = false;
  },
  onAdsToggle: (on) => {
    if (isRunning) player.ads = on;
  },
  onReload: () => {
    if (isRunning) triggerReloadAction();
  },
  onGrenade: () => {
    if (isRunning && gameMode !== 'hardcore') weapons.throwGrenade(player, audio);
  },
  onToggleGrenadeType: () => {
    if (!isRunning || gameMode === 'hardcore') return;
    const gType = weapons.toggleGrenadeType();
    touchCtrl.setGrenadeLabel(gType);
    showCallout(`GRANADA: ${gType === 'emp' ? 'PULSO PEM' : 'FRAGMENTACIÓN'}`, 'pickup');
  },
  onToggleAkMode: () => {
    if (!isRunning || weapons.current !== 'ak47') return;
    const mode = weapons.toggleAkMode();
    showCallout(`AK-47: MODO ${mode === 'burst' ? 'RÁFAGA x3' : 'AUTO'}`, 'chest');
  },
  onNextWeapon: () => {
    if (isRunning) weapons.cycleWeapon(1);
  },
  onPause: () => togglePause(),
});

const keys = Object.create(null);
let isRunning = false;
let isPaused = false;
let isGameOver = false;
let isChoosingUpgrade = false;
let isFiringHeld = false;
let gameMode = 'normal'; // 'normal' | 'blackout' | 'gungame' | 'hardcore'
let activeRunMode = 'normal';
let pendingModeConfirm = null;

let score = 0;
let nextScoreMilestoneIdx = 0;
let kills = 0;
let headshots = 0;
let shotsFired = 0;
let shotsHit = 0;
let comboCount = 0;
let comboTimer = 0;
let killStreak = 0;
let headshotStreak = 0;
let streakTimer = 0;
let streakBannerTimer = 0;
let hitstopTimer = 0;
let lastWave = 1;
let activeWeather = 'clear';
let lightningCooldown = 0;
let bombCooldown = 0;
let pendingBomb = null;
let lastDamageCause = '';
let gameOverLockTimer = 0;
let lastReverbSector = -1;
let swReg = null;
let reloadingForUpdate = false;
let bestScore = loadBestScore();

let lastTime = 0;
let fpsAccum = 0;
let fpsFrames = 0;
let hitFeedbackTimer = 0;
let calloutTimer = 0;

let stats = loadStats();
let settings = loadSettings();
let currentUpgradeChoices = [];

function loadBestScore() {
  try {
    const n = Number(localStorage.getItem(BEST_SCORE_KEY));
    return Number.isInteger(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(val) {
  try {
    localStorage.setItem(BEST_SCORE_KEY, String(Math.floor(val)));
  } catch {
    // Ignorar si no disponible
  }
}

function loadStats() {
  const def = { totalKills: 0, totalHeadshots: 0, bestWave: 1 };
  try {
    const raw = JSON.parse(localStorage.getItem(STATS_KEY) || '{}');
    return {
      totalKills: Number.isInteger(raw.totalKills) && raw.totalKills >= 0 ? raw.totalKills : 0,
      totalHeadshots: Number.isInteger(raw.totalHeadshots) && raw.totalHeadshots >= 0 ? raw.totalHeadshots : 0,
      bestWave: Number.isInteger(raw.bestWave) && raw.bestWave >= 1 ? raw.bestWave : 1,
    };
  } catch {
    return def;
  }
}

function saveStats() {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(stats));
  } catch {
    // Ignorar
  }
}

function loadTop5() {
  const def = { normal: [], blackout: [], gungame: [], hardcore: [] };
  try {
    const raw = JSON.parse(localStorage.getItem(TOP5_KEY) || '{}');
    for (const m of ['normal', 'blackout', 'gungame', 'hardcore']) {
      if (Array.isArray(raw[m])) {
        def[m] = raw[m].filter((x) => Number.isInteger(x) && x >= 0).slice(0, 5);
      }
    }
    return def;
  } catch {
    return def;
  }
}

function recordTop5(mode, val) {
  const top = loadTop5();
  const list = top[mode] || [];
  list.push(Math.floor(val));
  list.sort((a, b) => b - a);
  top[mode] = list.slice(0, 5);
  try {
    localStorage.setItem(TOP5_KEY, JSON.stringify(top));
  } catch {
    // Ignorar
  }
  return top[mode];
}

function loadSettings() {
  const isMobile = TouchControls.isTouchDevice();
  const def = {
    resolution: '320x200',
    floor: true,
    dither: true,
    particles: true,
    crt: false,
    touch: isMobile,
    autoFire: isMobile,
    vibrate: isMobile,
    sens: 24,
    volume: 55,
    skin: 'standard',
  };
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    return {
      resolution: raw.resolution === '480x300' || raw.resolution === '240x150' ? raw.resolution : '320x200',
      floor: typeof raw.floor === 'boolean' ? raw.floor : def.floor,
      dither: typeof raw.dither === 'boolean' ? raw.dither : def.dither,
      particles: typeof raw.particles === 'boolean' ? raw.particles : def.particles,
      crt: typeof raw.crt === 'boolean' ? raw.crt : def.crt,
      touch: isMobile ? (typeof raw.touch === 'boolean' ? raw.touch : true) : false,
      autoFire: isMobile ? (typeof raw.autoFire === 'boolean' ? raw.autoFire : true) : false,
      vibrate: isMobile ? (typeof raw.vibrate === 'boolean' ? raw.vibrate : true) : false,
      sens: Number.isFinite(Number(raw.sens)) ? Math.max(10, Math.min(50, Number(raw.sens))) : def.sens,
      volume: Number.isFinite(Number(raw.volume)) ? Math.max(0, Math.min(100, Number(raw.volume))) : def.volume,
      skin: ['standard', 'chrome', 'toxic', 'gold'].includes(raw.skin) ? raw.skin : 'standard',
    };
  } catch {
    return def;
  }
}

function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignorar
  }
}

function isSkinUnlocked(skin) {
  if (skin === 'chrome') return stats.bestWave >= 3;
  if (skin === 'toxic') return stats.bestWave >= 6;
  if (skin === 'gold') return stats.bestWave >= 10;
  return true;
}

function updateDynamicResolution() {
  const rh =
    settings.resolution === '480x300'
      ? 300
      : settings.resolution === '240x150'
        ? 150
        : 200;
  const cw = container.clientWidth || window.innerWidth || 16;
  const ch = container.clientHeight || window.innerHeight || 10;
  const ratio = Math.max(1.2, Math.min(2.4, cw / ch));
  const rw = Math.max(160, Math.round(rh * ratio));
  if (renderer.width !== rw || renderer.height !== rh) {
    renderer.setResolution(rw, rh);
  }
}

function applySettingsToEngine() {
  updateDynamicResolution();
  renderer.enableFloorCasting = settings.floor;
  renderer.enableDithering = settings.dither;
  renderer.enableParticles = settings.particles;
  const isMobile = TouchControls.isTouchDevice();
  renderer.enableCrt = settings.crt;
  touchCtrl.setEnabled(isMobile && settings.touch && isRunning);
  rowTouch.classList.toggle('hidden', !isMobile);
  rowAutofire.classList.toggle('hidden', !isMobile);
  if (rowVibrate) rowVibrate.classList.toggle('hidden', !isMobile);

  const isLowEnd = !settings.floor && !settings.dither && !settings.particles;
  renderer.showMinimap = !isLowEnd && gameMode !== 'hardcore';
  enemyMgr.maxActiveCap = isLowEnd ? 16 : 48;
  const baseDepth = settings.resolution === '480x300' ? 17 : DEFAULT_MAX_DEPTH;
  if (gameMode !== 'blackout') {
    renderer.maxDepth = isLowEnd ? 9 : baseDepth;
  }

  player.sensitivity = settings.sens * 0.0001;
  audio.setMasterVolume(settings.volume / 100);

  const chosenSkin = isSkinUnlocked(settings.skin) ? settings.skin : 'standard';
  applyWeaponSkin(assets, chosenSkin);

  // Sincronizar UI de ajustes
  optResolution.value = settings.resolution;
  optFloor.checked = settings.floor;
  optDither.checked = settings.dither;
  optParticles.checked = settings.particles;
  optCrt.checked = settings.crt;
  optTouch.checked = settings.touch;
  optAutofire.checked = settings.autoFire;
  if (optVibrate) optVibrate.checked = settings.vibrate;
  optSens.value = String(settings.sens);
  optVolume.value = String(settings.volume);
  optSkin.value = chosenSkin;
  skinStatusEl.textContent = t('skinMaxWave', { n: stats.bestWave });

  for (let i = 0; i < optSkin.options.length; i++) {
    const op = optSkin.options[i];
    op.disabled = !isSkinUnlocked(op.value);
  }
}

function showCallout(text, cls) {
  hitCalloutEl.textContent = text;
  hitCalloutEl.className = `hit-callout show ${cls}`;
  calloutTimer = 0.85;
}

function showStreakBanner(text) {
  streakBannerEl.textContent = text;
  streakBannerEl.classList.add('show');
  streakBannerTimer = 2.0;
}

function triggerHitMarker(zone) {
  hitMarkerEl.className = zone === 'head' ? 'hit-marker headshot show' : 'hit-marker show';
  hitFeedbackTimer = 0.14;
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    container.requestFullscreen?.().then(() => {
      if (TouchControls.isTouchDevice()) {
        screen.orientation?.lock?.('landscape').catch(() => {});
      }
    }).catch(() => {});
  } else {
    screen.orientation?.unlock?.();
    document.exitFullscreen?.().catch(() => {});
  }
}

function summonKenny(reason) {
  if (gameMode === 'hardcore') return;
  if (enemyMgr.spawnAlly(grid, player)) {
    audio.playRadioAlert();
    showStreakBanner(t('allyRescue', { name: enemyMgr.ally.name, reason }));
  }
}

const UPGRADE_POOL = [
  {
    id: 'hollow',
    key: 'upgHollow',
    apply: () => { weapons.chestDmgMul += 0.25; },
  },
  {
    id: 'extmag',
    key: 'upgExtmag',
    apply: () => { weapons.applyMagUpgrade(); },
  },
  {
    id: 'scavenger',
    key: 'upgScavenger',
    apply: () => {
      enemyMgr.dropBonus += 0.20;
      player.maxHp += 15;
      player.heal(20);
    },
  },
  {
    id: 'athlete',
    key: 'upgAthlete',
    apply: () => {
      player.speedMul += 0.12;
      player.staminaRegenMul += 0.25;
    },
  },
  {
    id: 'heavy_cal',
    key: 'upgHeavyCal',
    apply: () => { weapons.damageMul += 0.15; },
  },
  {
    id: 'sleight',
    key: 'upgSleight',
    apply: () => { weapons.reloadSpeedMul += 0.22; },
  },
  {
    id: 'pyro',
    key: 'upgPyro',
    apply: () => {
      weapons.explosionRadiusMul += 0.20;
      weapons.grenades = Math.min(6, weapons.grenades + 2);
    },
  },
  {
    id: 'vamp',
    key: 'upgVamp',
    apply: () => { player.vampOnHead += 3; },
  },
  {
    id: 'fmj',
    key: 'upgFmj',
    apply: () => { weapons.bonusPenetration += 1; },
  },
  {
    id: 'headhunter',
    key: 'upgHeadhunter',
    apply: () => { weapons.headDmgMul += 0.30; },
  },
  {
    id: 'juggernaut',
    key: 'upgJuggernaut',
    apply: () => {
      player.maxHp += 35;
      player.heal(40);
    },
  },
  {
    id: 'adrenaline',
    key: 'upgAdrenaline',
    apply: () => {
      player.maxStamina = Math.round(player.maxStamina * 1.35);
      player.stamina = player.maxStamina;
      player.speedMul += 0.10;
    },
  },
  {
    id: 'munitions',
    key: 'upgMunitions',
    apply: () => {
      weapons.addAmmoFromPickup(true);
      weapons.grenades = Math.min(6, weapons.grenades + 2);
    },
  },
  {
    id: 'shockwave',
    key: 'upgShockwave',
    apply: () => {
      weapons.damageMul += 0.12;
      weapons.explosionRadiusMul += 0.25;
    },
  },
  {
    id: 'stabilizer',
    key: 'upgStabilizer',
    apply: () => {
      weapons.recoilMul = Math.max(0.45, weapons.recoilMul - 0.35);
    },
  },
  {
    id: 'hazmat',
    key: 'upgHazmat',
    apply: () => {
      player.hazardResistMul = Math.max(0.35, player.hazardResistMul - 0.45);
    },
  },
  {
    id: 'regen',
    key: 'upgRegen',
    apply: () => {
      player.regenLowHp = true;
    },
  },
  {
    id: 'active_master',
    key: 'upgActiveMaster',
    apply: () => {
      weapons.activeBonusMul += 0.25;
    },
  },
  {
    id: 'bandolier',
    key: 'upgBandolier',
    apply: () => {
      for (const k of Object.keys(weapons.inventory)) {
        const inv = weapons.inventory[k];
        inv.reserve = Math.round(inv.reserve * 1.35 + inv.maxMag);
      }
    },
  },
  {
    id: 'adrenaline_rush',
    key: 'upgAdrenalineRush',
    apply: () => {
      weapons.reloadSpeedMul += 0.18;
      player.speedMul += 0.08;
    },
  },
];

function pickRandomUpgrades(pool, count) {
  const copy = [...pool];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy.slice(0, count);
}

function openUpgradeModal() {
  isRunning = false;
  isChoosingUpgrade = true;
  touchCtrl.setEnabled(false);
  isFiringHeld = false;
  weapons.isCookingGrenade = false;
  player.ads = false;
  audio.setWeatherRain(false);
  if (document.pointerLockElement === canvas) {
    document.exitPointerLock?.();
  }

  currentUpgradeChoices = pickRandomUpgrades(UPGRADE_POOL, 3);
  for (let i = 0; i < 3; i++) {
    upgradeButtons[i].textContent = `[${i + 1}] ${t(currentUpgradeChoices[i].key)}`;
  }
  upgradeModal.classList.remove('hidden');
}

function chooseUpgrade(idx) {
  if (!isChoosingUpgrade || !currentUpgradeChoices[idx]) return;
  currentUpgradeChoices[idx].apply();
  audio.playUnlock();
  isChoosingUpgrade = false;
  upgradeModal.classList.add('hidden');
  isRunning = true;
  audio.setWeatherRain(activeWeather === 'rain' || activeWeather === 'storm');
  const showTouch = TouchControls.isTouchDevice() && settings.touch;
  touchCtrl.setEnabled(showTouch);
  if (!showTouch) canvas.requestPointerLock?.();
}

const STREAK_LABELS = {
  2: 'streak2',
  3: 'streak3',
  5: 'streak5',
  8: 'streak8',
  10: 'streak10',
  12: 'streak12',
  15: 'streak15',
  18: 'streak18',
  22: 'streak22',
  25: 'streak25',
  32: 'streak32',
  40: 'streak40',
  50: 'streak50',
  60: 'streak60',
  75: 'streak75',
  100: 'streak100',
};

const SCORE_MILESTONES = [
  { pts: 5000, key: 'score5k' },
  { pts: 15000, key: 'score15k' },
  { pts: 30000, key: 'score30k' },
  { pts: 50000, key: 'score50k' },
  { pts: 100000, key: 'score100k' },
];

function checkScoreMilestones() {
  while (
    nextScoreMilestoneIdx < SCORE_MILESTONES.length &&
    score >= SCORE_MILESTONES[nextScoreMilestoneIdx].pts
  ) {
    showStreakBanner(t(SCORE_MILESTONES[nextScoreMilestoneIdx].key));
    nextScoreMilestoneIdx++;
  }
}

function handleBoomerExplosion(bx, by) {
  const res = weapons.explodeAt(
    bx,
    by,
    3.4,
    150,
    grid,
    enemyMgr.enemies,
    player,
    renderer,
    audio,
    (killedEnemy, z) => {
      enemyMgr.spawnPickup(killedEnemy.x, killedEnemy.y, player.hp);
      registerKill(z, killedEnemy);
    },
    applyPlayerDamage,
    () => enemyMgr.invalidateFlowField()
  );
  if (res && res.points > 0) {
    score += res.points;
    if (res.kills >= 2) showStreakBanner(t('chainReaction'));
  }
}

function registerKill(zone, killedEnemy = null) {
  kills++;
  stats.totalKills++;
  killStreak++;
  comboCount++;
  comboTimer = 4.5;
  streakTimer = 7.0;

  if (killedEnemy && killedEnemy.type === 'boomer') {
    handleBoomerExplosion(killedEnemy.x, killedEnemy.y);
  }
  if (killedEnemy && killedEnemy.type === 'boss') {
    const bossBonus = 500;
    score += bossBonus;
    weapons.grenades = Math.min(6, weapons.grenades + 2);
    player.heal(25);
    weapons.addAmmoFromPickup(true);
    audio.playUnlock();
    showStreakBanner(t('bossKilled', { pts: bossBonus }));
  }

  if (zone === 'head') {
    headshots++;
    stats.totalHeadshots++;
    headshotStreak++;
    if (player.vampOnHead > 0) {
      player.heal(player.vampOnHead);
    }
    if (headshotStreak === 3) showStreakBanner(t('hs3'));
    else if (headshotStreak === 5) showStreakBanner(t('hs5'));
    else if (headshotStreak === 8) showStreakBanner(t('hs8'));
    else if (headshotStreak === 12) showStreakBanner(t('hs12'));
  } else {
    headshotStreak = 0;
  }

  if (kills === 75) {
    weapons.damageMul = Math.max(weapons.damageMul, 1.15);
    showStreakBanner(t('mastery1'));
  } else if (kills === 150) {
    weapons.damageMul = Math.max(weapons.damageMul, 1.35);
    showStreakBanner(t('mastery2'));
  } else if (kills === 120 && !player.overhealUnlocked && gameMode !== 'hardcore') {
    player.overhealUnlocked = true;
    showStreakBanner(t('overheal'));
  } else if (kills === 250) {
    weapons.damageMul = Math.max(weapons.damageMul, 1.60);
    showStreakBanner(t('mastery3'));
  } else if (STREAK_LABELS[killStreak]) {
    showStreakBanner(t(STREAK_LABELS[killStreak]));
  } else if (kills === 50) {
    showStreakBanner(t('shadowsAwake'));
  }

  checkScoreMilestones();

  if (kills > 0 && kills % 100 === 0) {
    summonKenny(t('allyKills', { n: kills }));
  } else if (killStreak === 25) {
    summonKenny(t('allyStreak25'));
  }

  if (gameMode === 'gungame') {
    if (kills % 8 === 0) {
      const firearms = ['deagle', 'ak47', 'shotgun', 'sniper', 'rpg'];
      const nextName = firearms[(Math.floor(kills / 8)) % firearms.length];
      weapons.current = nextName;
      const inv = weapons.inventory[nextName];
      inv.mag = inv.maxMag;
      inv.reserve = Math.max(inv.reserve, inv.maxMag * 3);
      audio.playUnlock();
      showStreakBanner(t('gunGameNext', { wpn: nextName.toUpperCase() }));
    }
  } else {
    if (kills >= 10 && weapons.unlockWeapon('ak47')) {
      audio.playUnlock();
      showCallout(t('unlockAk'), 'pickup');
    } else if (kills >= 25 && weapons.unlockWeapon('shotgun')) {
      audio.playUnlock();
      showCallout(t('unlockShotgun'), 'pickup');
    } else if (kills >= 35 && weapons.unlockWeapon('sniper')) {
      audio.playUnlock();
      showCallout(t('unlockSniper'), 'pickup');
    } else if (kills >= 60 && weapons.unlockWeapon('rpg')) {
      audio.playUnlock();
      showCallout(t('unlockRpg'), 'pickup');
    }
  }
}

function setupGameMode() {
  const isLowEnd = !settings.floor && !settings.dither && !settings.particles;
  renderer.maxDepth = gameMode === 'blackout' ? 6 : isLowEnd ? 9 : DEFAULT_MAX_DEPTH;
  if (gameMode === 'hardcore') {
    player.recoilScale = 1.35;
    weapons.hardcoreMode = true;
    weapons.ammoDropMul = 0.65;
    weapons.grenades = 0;
    weapons.inventory.deagle.reserve = 18;
    weapons.inventory.ak47.reserve = 60;
    weapons.inventory.shotgun.reserve = 16;
    weapons.inventory.sniper.reserve = 12;
    weapons.inventory.rpg.reserve = 4;
    renderer.showMinimap = false;
    crosshairEl.classList.add('no-reticle');
    container.classList.add('hardcore-hud');
  } else {
    crosshairEl.classList.remove('no-reticle');
    container.classList.remove('hardcore-hud');
  }
  if (gameMode === 'gungame') {
    for (let i = 0; i < SLOT_ORDER.length; i++) {
      weapons.unlockWeapon(SLOT_ORDER[i]);
    }
  }
}

function startGame() {
  if (isGameOver && gameOverLockTimer > 0) return;
  audio.init();
  audio.startMusic();
  if (isGameOver || (!isPaused && !isRunning)) {
    grid = generateMap(1337);
    renderer.resetExploration();
    player.reset();
    weapons.reset();
    enemyMgr.reset();
    setupGameMode();
    applySettingsToEngine();
    score = 0;
    nextScoreMilestoneIdx = 0;
    kills = 0;
    headshots = 0;
    shotsFired = 0;
    shotsHit = 0;
    comboCount = 0;
    comboTimer = 0;
    killStreak = 0;
    headshotStreak = 0;
    streakTimer = 0;
    hitstopTimer = 0;
    lastWave = 1;
    lastDamageCause = '';
    gameOverLockTimer = 0;
    lastReverbSector = -1;
    activeRunMode = gameMode;
    activeWeather = 'clear';
    lightningCooldown = 0;
    bombCooldown = 0;
    pendingBomb = null;
    renderer.setWeather('clear');
    audio.setWeatherRain(false);
    isGameOver = false;
    isPaused = false;
  } else if (isPaused) {
    isPaused = false;
    audio.setWeatherRain(activeWeather === 'rain' || activeWeather === 'storm');
  }

  isRunning = true;
  if (modeConfirmEl) modeConfirmEl.classList.add('hidden');
  pendingModeConfirm = null;
  const showTouch = TouchControls.isTouchDevice() && settings.touch;
  touchCtrl.setEnabled(showTouch);
  btnRestart.classList.add('hidden');
  overlay.classList.add('hidden');
  settingsModal.classList.add('hidden');
  if (!showTouch) {
    canvas.requestPointerLock?.();
  } else if (!document.fullscreenElement) {
    // En móvil, intentar pantalla completa + orientación horizontal al iniciar
    container.requestFullscreen?.().then(() => {
      screen.orientation?.lock?.('landscape').catch(() => {});
    }).catch(() => {});
  }
}

function restartGame() {
  isPaused = false;
  isGameOver = true;
  startGame();
}

function renderOverlayStats(modeBest, modeTop) {
  const acc = shotsFired > 0 ? Math.min(100, Math.round((shotsHit / shotsFired) * 100)) : 0;
  finalWave.textContent = String(enemyMgr.wave);
  finalScore.textContent = String(score);
  if (finalKills) finalKills.textContent = String(kills);
  finalHeadshots.textContent = String(headshots);
  finalAccuracy.textContent = `${acc}%`;
  finalBest.textContent = String(modeBest);
  finalTop3.textContent = modeTop.slice(0, 3).join(' / ') || String(score);
  if (finalCause) finalCause.textContent = isGameOver ? (lastDamageCause || '-') : '-';
  if (statCauseRow) statCauseRow.classList.toggle('hidden', !isGameOver);
  overlayStats.classList.remove('hidden');
}

function togglePause() {
  if (isGameOver || isChoosingUpgrade || (!isRunning && !isPaused)) return;
  if (!isPaused) {
    isPaused = true;
    isRunning = false;
    touchCtrl.setEnabled(false);
    isFiringHeld = false;
    weapons.isCookingGrenade = false;
    player.ads = false;
    audio.stopMusic();
    audio.setWeatherRain(false);
    saveStats();
    if (document.pointerLockElement === canvas) {
      document.exitPointerLock?.();
    }
    const modeTop = loadTop5()[gameMode] || [];
    const modeBest = Math.max(score, modeTop[0] || 0);
    overlayTitle.textContent = t('pauseTitle');
    overlaySubtitle.textContent = t('pauseSubtitle');
    renderOverlayStats(modeBest, modeTop);
    btnStart.textContent = t('btnContinue');
    btnRestart.classList.remove('hidden');
    overlay.classList.remove('hidden');
  } else {
    startGame();
  }
}

function openSettings() {
  if (isRunning) togglePause();
  applySettingsToEngine();
  settingsModal.classList.remove('hidden');
}

function renderFrame(dt = 0.016) {
  renderer.render(
    grid,
    player,
    enemyMgr.enemies,
    enemyMgr.pickups,
    weapons,
    enemyMgr.props,
    enemyMgr.acidPool,
    enemyMgr.ally,
    enemyMgr.beacon,
    enemyMgr.bloodGrid,
    kills,
    dt
  );
  updateHud();
}

function closeSettings() {
  settings.resolution = optResolution.value;
  settings.floor = optFloor.checked;
  settings.dither = optDither.checked;
  settings.particles = optParticles.checked;
  settings.crt = optCrt.checked;
  settings.touch = TouchControls.isTouchDevice() ? optTouch.checked : false;
  settings.autoFire = TouchControls.isTouchDevice() ? optAutofire.checked : false;
  settings.vibrate = TouchControls.isTouchDevice() && optVibrate ? optVibrate.checked : false;
  settings.sens = Number(optSens.value);
  settings.volume = Number(optVolume.value);
  settings.skin = optSkin.value;
  saveSettings();
  applySettingsToEngine();
  settingsModal.classList.add('hidden');
  renderFrame(0.016);
}

function vibrate(pattern) {
  if (settings.vibrate && TouchControls.isTouchDevice()) {
    navigator.vibrate?.(pattern);
  }
}

function triggerGameOver() {
  isRunning = false;
  isPaused = false;
  isGameOver = true;
  gameOverLockTimer = 0.8;
  touchCtrl.setEnabled(false);
  isFiringHeld = false;
  weapons.isCookingGrenade = false;
  player.ads = false;
  audio.stopMusic();
  audio.setWeatherRain(false);
  saveStats();
  if (document.pointerLockElement === canvas) {
    document.exitPointerLock?.();
  }
  const modeTop = recordTop5(gameMode, score);
  const modeBest = modeTop[0] || score;
  if (score > bestScore) {
    bestScore = score;
    saveBestScore(bestScore);
  }
  overlayTitle.textContent = t('gameOverTitle');
  overlaySubtitle.textContent = t('gameOverSubtitle');
  renderOverlayStats(modeBest, modeTop);
  btnRestart.classList.add('hidden');
  btnStart.textContent = t('btnRetry');
  overlay.classList.remove('hidden');
}

function applyPlayerDamage(dmg, attackerX, attackerY, causeOverride = '') {
  if (player.hurtTimer > 0) return;
  let effDmg = gameMode === 'hardcore' ? Math.round(dmg * 1.5) : dmg;
  const secLabel = t(`sec${getSector(player.x, player.y).index}`);
  if (causeOverride) {
    lastDamageCause = causeOverride;
  } else if (attackerX === undefined && attackerY === undefined) {
    effDmg = Math.max(1, Math.round(effDmg * player.hazardResistMul));
    lastDamageCause = t('causeExplosion', { sec: secLabel });
  } else {
    lastDamageCause = t('causeZombie', { enemy: 'Zombie', sec: secLabel });
  }
  player.hp -= effDmg;
  player.hurtTimer = 0.35;
  audio.playPlayerHurt();
  vibrate(35);
  if (attackerX !== undefined && attackerY !== undefined) {
    const rel = Math.atan2(toroidalDelta(player.y, attackerY), toroidalDelta(player.x, attackerX)) - player.angle;
    renderer.triggerDamageArc(rel);
  }
  if (player.hp <= 0) {
    player.hp = 0;
    triggerGameOver();
  } else if (player.hp <= 30) {
    summonKenny(t('allyEmergency'));
  }
}

function processFireResult(res) {
  if (!res || !res.hit) return;
  shotsHit++;
  const comboMul = 1 + Math.min(2.5, Math.floor(comboCount / 3) * 0.25);
  const fogMul = enemyMgr.mutator === 'acid_fog' ? 1.5 : 1.0;
  const pts = Math.round((res.points || 0) * comboMul * fogMul);
  score += pts;
  triggerHitMarker(res.zone);

  if (res.electric) {
    showCallout(t('electricShock'), 'pickup');
    return;
  }

  if (res.finisher) {
    hitstopTimer = 0.032;
    player.heal(12);
    player.stamina = Math.min(player.maxStamina, player.stamina + 30);
    const ammoMsg = weapons.addAmmoFromPickup(false, 4);
    showStreakBanner(t('execution'));
    showCallout(`+12 HP · ${ammoMsg}`, 'pickup');
    return;
  }

  if (res.explosionKills >= 2) {
    showStreakBanner(t('totalClean'));
  }
  if (res.zone === 'head') {
    showCallout(t('hsCallout', { pts: res.points }), 'head');
  } else if (res.zone === 'legs') {
    showCallout(t('legsCallout', { pts: res.points }), 'legs');
  } else {
    showCallout(t('chestCallout', { pts: res.points }), 'chest');
  }
}

function handleEnemyKilled(killedEnemy, zone) {
  enemyMgr.spawnPickup(killedEnemy.x, killedEnemy.y, player.hp);
  registerKill(zone, killedEnemy);
}

function handleElectricStun(ex, ey) {
  enemyMgr.registerElectricBoxUsed(Math.floor(ex), Math.floor(ey));
  enemyMgr.stunInRadius(ex, ey, 2.6, 2.2);
}

function triggerReloadAction() {
  const res = weapons.startReload(audio);
  if (res === 'success') showCallout(t('activeReloadOk'), 'pickup');
  else if (res === 'fail') showCallout(t('activeReloadFail'), 'head');
}

function handleFire(heavyMelee = false) {
  if (!isRunning) return;
  if (weapons.current !== 'knife' && weapons.cooldown <= 0 && !weapons.isReloading) {
    const ammo = weapons.getActiveAmmo();
    if (ammo && ammo.mag > 0) shotsFired++;
  }
  const res = weapons.fire(
    player,
    grid,
    enemyMgr.enemies,
    enemyMgr.props,
    renderer,
    audio,
    handleEnemyKilled,
    applyPlayerDamage,
    () => enemyMgr.invalidateFlowField(),
    handleElectricStun,
    touchCtrl.enabled,
    heavyMelee
  );
  if (res && (weapons.current === 'shotgun' || weapons.current === 'rpg')) {
    vibrate(24);
  }
  processFireResult(res);
}

function handleToggleMusic() {
  audio.init();
  const on = audio.toggleMusic();
  btnMusic.textContent = on ? '♪ ON' : '♪ OFF';
}

// Eventos
function refreshLanguageUi() {
  applyStaticI18n();
  if (btnUpdatePwa && !swReg?.waiting) {
    btnUpdatePwa.textContent = t('btnUpdatePwa', { ver: APP_VERSION });
  }
  if (isPaused) {
    overlayTitle.textContent = t('pauseTitle');
    overlaySubtitle.textContent = t('pauseSubtitle');
    btnStart.textContent = t('btnContinue');
  } else if (isGameOver) {
    overlayTitle.textContent = t('gameOverTitle');
    overlaySubtitle.textContent = t('gameOverSubtitle');
    btnStart.textContent = t('btnRetry');
  } else {
    overlaySubtitle.textContent = t('titleSubtitle');
    btnStart.textContent = t('btnPlay');
  }
  lastHud.wName = null;
  lastHud.sector = null;
  if (skinStatusEl) skinStatusEl.textContent = t('skinMaxWave', { n: stats.bestWave });
  updateHud();
}

window.addEventListener('resize', () => {
  updateDynamicResolution();
  if (!isRunning) renderFrame(0.016);
});

if (appVersionEl) appVersionEl.textContent = APP_VERSION;
if (btnLang) {
  btnLang.addEventListener('click', () => {
    setLang(getLang() === 'es' ? 'en' : 'es');
    refreshLanguageUi();
  });
}
if (hudWeaponBox) {
  hudWeaponBox.addEventListener('touchstart', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (isRunning) weapons.cycleWeapon(1);
  }, { passive: false });
  hudWeaponBox.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isRunning) weapons.cycleWeapon(1);
  });
}
btnStart.addEventListener('click', startGame);
btnRestart.addEventListener('click', restartGame);
btnOpenSettings.addEventListener('click', openSettings);
function handleHudGear() {
  if (isRunning) togglePause();
  else openSettings();
}

btnSettings.addEventListener('touchstart', (e) => {
  e.preventDefault();
  e.stopPropagation();
  handleHudGear();
}, { passive: false });
btnSettings.addEventListener('click', (e) => {
  e.stopPropagation();
  handleHudGear();
});
btnCloseSettings.addEventListener('click', closeSettings);
btnMusic.addEventListener('click', handleToggleMusic);
btnFullscreen.addEventListener('click', toggleFullscreen);

btnPresetPotato.addEventListener('click', () => {
  optResolution.value = '240x150';
  optFloor.checked = false;
  optDither.checked = false;
  optParticles.checked = false;
});

function setActiveModeButton(mode) {
  for (let j = 0; j < modeButtons.length; j++) {
    modeButtons[j].classList.toggle('active', (modeButtons[j].dataset.mode || 'normal') === mode);
  }
}

for (let i = 0; i < modeButtons.length; i++) {
  modeButtons[i].addEventListener('click', () => {
    const picked = modeButtons[i].dataset.mode || 'normal';
    setActiveModeButton(picked);
    if (isPaused && picked !== activeRunMode && modeConfirmEl && modeConfirmTextEl) {
      pendingModeConfirm = picked;
      const labelKey = picked === 'blackout' ? 'modeBlackout' : picked === 'gungame' ? 'modeGunGame' : picked === 'hardcore' ? 'modeHardcore' : 'modeNormal';
      modeConfirmTextEl.textContent = t('confirmModeMsg', { mode: t(labelKey) });
      modeConfirmEl.classList.remove('hidden');
      return;
    }
    if (modeConfirmEl) modeConfirmEl.classList.add('hidden');
    pendingModeConfirm = null;
    gameMode = picked;
  });
}

if (btnModeYes) {
  btnModeYes.addEventListener('click', () => {
    if (!pendingModeConfirm) return;
    gameMode = pendingModeConfirm;
    pendingModeConfirm = null;
    if (modeConfirmEl) modeConfirmEl.classList.add('hidden');
    restartGame();
  });
}

if (btnModeNo) {
  btnModeNo.addEventListener('click', () => {
    pendingModeConfirm = null;
    if (modeConfirmEl) modeConfirmEl.classList.add('hidden');
    setActiveModeButton(activeRunMode);
  });
}

for (let i = 0; i < upgradeButtons.length; i++) {
  upgradeButtons[i].addEventListener('click', () => chooseUpgrade(i));
}

canvas.addEventListener('click', () => {
  if (isRunning && document.pointerLockElement !== canvas) {
    audio.init();
    canvas.requestPointerLock?.();
  }
});

canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('mousedown', (e) => {
  if (!isRunning) return;
  if (e.target && e.target.closest && e.target.closest('button')) return;
  if (e.button === 0) {
    isFiringHeld = true;
    handleFire();
  } else if (e.button === 2) {
    if (weapons.current === 'knife') {
      if (player.stamina >= 15 && weapons.cooldown <= 0) {
        player.stamina -= 15;
        handleFire(true);
      } else {
        handleFire(false);
      }
    } else {
      player.ads = true;
    }
  }
});

document.addEventListener('pointerlockchange', () => {
  if (
    isRunning &&
    !isPaused &&
    !isGameOver &&
    !isChoosingUpgrade &&
    !TouchControls.isTouchDevice() &&
    document.pointerLockElement !== canvas
  ) {
    togglePause();
  }
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) {
    isFiringHeld = false;
  } else if (e.button === 2) {
    player.ads = false;
  }
});

window.addEventListener('mousemove', (e) => {
  if (!isRunning) return;
  if (document.pointerLockElement === canvas) {
    player.applyMouseDelta(e.movementX, e.movementY);
  }
});

window.addEventListener('keydown', (e) => {
  keys[e.code] = true;

  if (isChoosingUpgrade) {
    if (e.code === 'Digit1') chooseUpgrade(0);
    else if (e.code === 'Digit2') chooseUpgrade(1);
    else if (e.code === 'Digit3') chooseUpgrade(2);
    return;
  }

  if (e.code === 'F3') {
    e.preventDefault();
    renderer.showDebug = !renderer.showDebug;
    return;
  }
  if (e.code === 'KeyO') {
    if (settingsModal.classList.contains('hidden')) openSettings();
    else closeSettings();
    return;
  }
  if (e.code === 'KeyP') {
    togglePause();
    return;
  }
  if (e.code === 'KeyM') {
    handleToggleMusic();
    return;
  }
  if (e.code === 'KeyF') {
    toggleFullscreen();
    return;
  }
  if (!isRunning) return;

  if (e.code === 'Tab') {
    e.preventDefault();
    if (gameMode !== 'hardcore') renderer.showMinimap = !renderer.showMinimap;
    return;
  }

  if (e.code === 'Digit1') weapons.switchWeapon(1);
  else if (e.code === 'Digit2') weapons.switchWeapon(2);
  else if (e.code === 'Digit3') weapons.switchWeapon(3);
  else if (e.code === 'Digit4') weapons.switchWeapon(4);
  else if (e.code === 'Digit5') weapons.switchWeapon(5);
  else if (e.code === 'Digit6') weapons.switchWeapon(6);
  else if (e.code === 'KeyQ') weapons.cycleWeapon(-1);
  else if (e.code === 'KeyE') weapons.cycleWeapon(1);
  else if (e.code === 'KeyR') triggerReloadAction();
  else if (e.code === 'KeyT' && gameMode !== 'hardcore') {
    const gType = weapons.toggleGrenadeType();
    touchCtrl.setGrenadeLabel(gType);
    showCallout(t('grenadeType', { type: gType === 'emp' ? t('grenadeEmp') : t('grenadeFrag') }), 'pickup');
  } else if (e.code === 'KeyB' && weapons.current === 'ak47') {
    const mode = weapons.toggleAkMode();
    showCallout(t('akModeBanner', { mode: mode === 'burst' ? t('modeBurst') : t('modeAuto') }), 'chest');
  } else if (e.code === 'KeyG' && !e.repeat && gameMode !== 'hardcore') {
    if (weapons.startCookGrenade(audio)) {
      showCallout('COCINANDO GRANADA...', 'legs');
    }
  } else if (e.code === 'Space') {
    e.preventDefault();
    handleFire();
  }
});

window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'KeyG' && isRunning) {
    weapons.releaseCookedGrenade(player, audio);
  }
});

window.addEventListener('blur', () => {
  for (const k in keys) keys[k] = false;
  isFiringHeld = false;
  player.ads = false;
  if (isRunning && weapons.isCookingGrenade) {
    weapons.releaseCookedGrenade(player, audio);
  }
  if (isRunning && !isPaused && !isGameOver && !isChoosingUpgrade) {
    togglePause();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && isRunning && !isPaused && !isGameOver && !isChoosingUpgrade) {
    for (const k in keys) keys[k] = false;
    togglePause();
  }
});

window.addEventListener('wheel', (e) => {
  if (!isRunning) return;
  weapons.cycleWeapon(e.deltaY > 0 ? 1 : -1);
});

const WEAPON_LABEL_KEYS = {
  knife: 'wpnKnife',
  deagle: 'wpnDeagle',
  ak47: 'wpnAk47',
  shotgun: 'wpnShotgun',
  sniper: 'wpnSniper',
  rpg: 'wpnRpg',
};

const lastHud = Object.create(null);

function setHudText(key, el, val) {
  if (lastHud[key] !== val) {
    lastHud[key] = val;
    el.textContent = val;
  }
}

function updateHud() {
  const sec = getSector(player.x, player.y);
  setHudText('sector', hudSector, `${sec.code} · ${t(`sec${sec.index}`)}`);
  setHudText('wave', hudWave, String(enemyMgr.wave));
  setHudText('enemies', hudEnemies, String(enemyMgr.getActiveCount()));
  setHudText('kills', hudKills, String(kills));
  setHudText('score', hudScore, String(score));
  setHudText('health', hudHealth, String(Math.max(0, Math.ceil(player.hp))));

  const hpPct = Math.round(Math.max(0, player.hp / player.maxHp) * 100);
  if (lastHud.hpPct !== hpPct) {
    lastHud.hpPct = hpPct;
    const barRatio = Math.min(1, Math.max(0, hpPct / 100));
    hudHealthBar.style.transform = `scaleX(${barRatio.toFixed(2)})`;
    hudHealthBar.style.backgroundColor = hpPct > 100 ? '#38bdf8' : hpPct > 50 ? '#22c55e' : hpPct > 25 ? '#f59e0b' : '#e11d48';
  }

  const stamPct = Math.round(Math.max(0, player.stamina / player.maxStamina) * 100);
  const stamCol = player.exhausted ? '#f59e0b' : '#38bdf8';
  if (lastHud.stamPct !== stamPct || lastHud.stamCol !== stamCol) {
    lastHud.stamPct = stamPct;
    lastHud.stamCol = stamCol;
    hudStaminaBar.style.transform = `scaleX(${(stamPct / 100).toFixed(2)})`;
    hudStaminaBar.style.backgroundColor = stamCol;
  }

  const gTag = weapons.grenadeType === 'emp' ? 'PEM' : 'FRAG';
  const grenText = weapons.isCookingGrenade
    ? `[G] ${weapons.cookTimer.toFixed(1)}s!`
    : `[G] ${gTag} ${weapons.grenades}`;
  setHudText('grenades', hudGrenades, grenText);

  const cur = weapons.current;
  const activeAmmo = weapons.getActiveAmmo();
  setHudText('wName', hudWeaponName, t(WEAPON_LABEL_KEYS[cur] || 'wpnDeagle'));
  if (lastHud.cur !== cur || lastHud.akMode !== weapons.akFireMode) {
    lastHud.cur = cur;
    lastHud.akMode = weapons.akFireMode;
    hudFireMode.classList.toggle('hidden', cur !== 'ak47');
    if (cur === 'ak47') {
      hudFireMode.textContent = weapons.akFireMode === 'burst' ? '[B] RÁFAGA' : '[B] AUTO';
    }
    slot1El.classList.toggle('active', cur === 'knife');
    slot2El.classList.toggle('active', cur === 'deagle');
    slot3El.classList.toggle('active', cur === 'ak47');
    slot4El.classList.toggle('active', cur === 'shotgun');
    slot5El.classList.toggle('active', cur === 'sniper');
    slot6El.classList.toggle('active', cur === 'rpg');
  }

  const ammoText = cur === 'knife' ? '∞' : `${activeAmmo.mag} / ${activeAmmo.reserve}`;
  setHudText('ammo', hudAmmo, ammoText);
  if (lastHud.reloading !== weapons.isReloading) {
    lastHud.reloading = weapons.isReloading;
    hudReloadBadge.classList.toggle('hidden', !weapons.isReloading);
    if (reloadHudEl) reloadHudEl.classList.toggle('hidden', !weapons.isReloading);
  }
  if (weapons.isReloading && reloadFillEl && weapons.reloadDuration > 0) {
    const prog = Math.max(0, Math.min(1, 1 - weapons.reloadTimer / weapons.reloadDuration));
    reloadFillEl.style.setProperty('--reload-deg', `${(prog * 360).toFixed(1)}deg`);
    reloadFillEl.className = weapons.activeReloadStatus === 'success'
      ? 'reload-ring success'
      : weapons.activeReloadStatus === 'fail'
        ? 'reload-ring fail'
        : 'reload-ring';
  }
  const bloomPx = (weapons.bloom * 22).toFixed(1);
  if (lastHud.bloomPx !== bloomPx) {
    lastHud.bloomPx = bloomPx;
    crosshairEl.style.setProperty('--bloom-px', `${bloomPx}px`);
  }

  if (lastHud.uAk !== weapons.unlocked.ak47) {
    lastHud.uAk = weapons.unlocked.ak47;
    slot3El.classList.toggle('hidden', !weapons.unlocked.ak47);
    if (weapons.unlocked.ak47) slot3El.textContent = t('slotAk').replace(/\s*\(\d+\)$/, '');
  }
  if (lastHud.uSg !== weapons.unlocked.shotgun) {
    lastHud.uSg = weapons.unlocked.shotgun;
    slot4El.classList.toggle('hidden', !weapons.unlocked.shotgun);
    if (weapons.unlocked.shotgun) slot4El.textContent = t('slotShotgun').replace(/\s*\(\d+\)$/, '');
  }
  if (lastHud.uSn !== weapons.unlocked.sniper) {
    lastHud.uSn = weapons.unlocked.sniper;
    slot5El.classList.toggle('hidden', !weapons.unlocked.sniper);
    if (weapons.unlocked.sniper) slot5El.textContent = t('slotSniper').replace(/\s*\(\d+\)$/, '');
  }
  if (lastHud.uRp !== weapons.unlocked.rpg) {
    lastHud.uRp = weapons.unlocked.rpg;
    slot6El.classList.toggle('hidden', !weapons.unlocked.rpg);
    if (weapons.unlocked.rpg) slot6El.textContent = t('slotRpg').replace(/\s*\(\d+\)$/, '');
  }

  const adsOn = player.ads && cur !== 'knife';
  if (lastHud.adsOn !== adsOn) {
    lastHud.adsOn = adsOn;
    crosshairEl.classList.toggle('ads', adsOn);
  }
  const vigOn = player.hurtTimer > 0 || player.hp <= 25;
  if (lastHud.vigOn !== vigOn) {
    lastHud.vigOn = vigOn;
    vignetteEl.classList.toggle('active', vigOn);
  }
}

function loop(timestamp) {
  if (!lastTime) lastTime = timestamp;
  const dt = Math.min(0.05, (timestamp - lastTime) / 1000);
  lastTime = timestamp;

  if (gameOverLockTimer > 0) gameOverLockTimer = Math.max(0, gameOverLockTimer - dt);

  if (hitFeedbackTimer > 0) {
    hitFeedbackTimer -= dt;
    if (hitFeedbackTimer <= 0) hitMarkerEl.classList.remove('show', 'headshot');
  }

  if (calloutTimer > 0) {
    calloutTimer -= dt;
    if (calloutTimer <= 0) hitCalloutEl.classList.remove('show');
  }

  if (streakBannerTimer > 0) {
    streakBannerTimer -= dt;
    if (streakBannerTimer <= 0) streakBannerEl.classList.remove('show');
  }

  if (isRunning) {
    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum >= 0.5) {
      hudFps.textContent = String(Math.round(fpsFrames / fpsAccum));
      fpsAccum = 0;
      fpsFrames = 0;
    }

    const tSim0 = performance.now();
    if (hitstopTimer > 0) {
      hitstopTimer -= dt;
    } else {
      if (streakTimer > 0) {
        streakTimer -= dt;
        if (streakTimer <= 0) killStreak = 0;
      }
      if (comboTimer > 0) {
        comboTimer -= dt;
        if (comboTimer <= 0) comboCount = 0;
      }

      // Profundidad dinámica según resolución, Modo Apagón, SEC-C y Mutador Niebla Ácida
      const isLowEnd = !settings.floor && !settings.dither && !settings.particles;
      const baseDepth = settings.resolution === '480x300' ? 17 : DEFAULT_MAX_DEPTH;
      let effDepth = gameMode === 'blackout' ? 6 : isLowEnd ? 9 : baseDepth;
      if (getSector(player.x, player.y).index === 2) effDepth -= 2;
      if (enemyMgr.mutator === 'acid_fog') effDepth -= 3;
      renderer.maxDepth = Math.max(5, effDepth);

      player.update(dt, keys, grid, weapons.current, touchCtrl.enabled ? touchCtrl.move : null, touchCtrl.enabled);

      // Dubstep reactivo según sprint, racha o salud crítica + reverb por sector
      audio.setMusicIntensity(player.isSprinting || killStreak >= 5 || player.hp <= 30);
      const curSecIdx = getSector(player.x, player.y).index;
      if (curSecIdx !== lastReverbSector) {
        lastReverbSector = curSecIdx;
        audio.setSectorReverb(curSecIdx);
      }

      if (activeWeather === 'storm') {
        lightningCooldown -= dt;
        if (lightningCooldown <= 0) {
          lightningCooldown = 4 + Math.random() * 6;
          renderer.triggerLightning();
          audio.playThunder();
        }
      } else if (activeWeather === 'bomb') {
        if (pendingBomb) {
          pendingBomb.timer -= dt;
          if (pendingBomb.timer <= 0) {
            const b = pendingBomb;
            pendingBomb = null;
            enemyMgr.markCrater(b.x, b.y);
            vibrate([45, 30, 60]);
            const bombSec = t(`sec${getSector(b.x, b.y).index}`);
            const bRes = weapons.explodeAt(
              b.x,
              b.y,
              3.2,
              130,
              grid,
              enemyMgr.enemies,
              player,
              renderer,
              audio,
              handleEnemyKilled,
              (d) => applyPlayerDamage(Math.min(30, d), undefined, undefined, t('causeBombardment', { sec: bombSec })),
              () => enemyMgr.invalidateFlowField()
            );
            if (bRes && bRes.points > 0) {
              score += bRes.points;
              checkScoreMilestones();
            }
          }
        } else {
          bombCooldown -= dt;
          if (bombCooldown <= 0) {
            bombCooldown = 4 + Math.random() * 4.5;
            const ang = Math.random() * Math.PI * 2;
            const dist = 1.6 + Math.random() * 3.8;
            const bx = wrapCoord(player.x + Math.cos(ang) * dist);
            const by = wrapCoord(player.y + Math.sin(ang) * dist);
            if (getCell(grid, bx, by) === 0) {
              pendingBomb = { x: bx, y: by, timer: 1.35 };
              renderer.triggerBombMarker(bx, by, 1.35);
              audio.playBombWhistle();
            }
          }
        }
      }

      if (isFiringHeld && weapons.isAutomatic()) {
        handleFire();
      } else if (
        TouchControls.isTouchDevice() &&
        settings.autoFire &&
        weapons.cooldown <= 0 &&
        !weapons.isReloading
      ) {
        const minD = weapons.current === 'rpg' ? 2.5 : 0.15;
        const maxD = weapons.current === 'knife' ? 1.55 : renderer.maxDepth;
        if (weapons.hasTargetInCrosshair(player, enemyMgr.enemies, renderer, minD, maxD)) {
          handleFire();
        }
      }

      const expRes = weapons.update(
        dt,
        grid,
        enemyMgr.enemies,
        enemyMgr.props,
        player,
        renderer,
        audio,
        handleEnemyKilled,
        applyPlayerDamage,
        () => enemyMgr.invalidateFlowField(),
        processFireResult,
        handleElectricStun,
        () => { shotsFired++; }
      );
      if (expRes) {
        score += expRes.points;
        if (expRes.kills >= 2) {
          showStreakBanner('¡LIMPIEZA TOTAL!');
        } else {
          showCallout(`¡EXPLOSIÓN +${expRes.points}!`, 'head');
        }
      }

      const playerMoved = Boolean(
        keys.KeyW || keys.KeyA || keys.KeyS || keys.KeyD ||
        (touchCtrl.enabled && (Math.abs(touchCtrl.move.x) > 0.15 || Math.abs(touchCtrl.move.y) > 0.15))
      );
      enemyMgr.update(
        dt,
        grid,
        player,
        weapons,
        audio,
        (dmg, ax, ay) => applyPlayerDamage(dmg, ax, ay),
        (label) => showCallout(label, 'pickup'),
        kills,
        playerMoved,
        (killedByAlly) => {
          score += 75;
          registerKill('chest', killedByAlly);
        },
        handleBoomerExplosion,
        renderer.maxDepth,
        activeWeather,
        (burnedEnemy) => {
          score += 60;
          registerKill('chest', burnedEnemy);
        }
      );

      if (enemyMgr.wave > lastWave) {
        lastWave = enemyMgr.wave;
        if (lastWave > stats.bestWave) {
          stats.bestWave = lastWave;
          saveStats();
        }
        if (gameMode !== 'hardcore' && weapons.grenades < 4) weapons.grenades++;

        // Desbloquear y equipar skins automáticamente por oleada
        const waveSkin = lastWave === 3 ? 'chrome' : lastWave === 6 ? 'toxic' : lastWave === 10 ? 'gold' : null;
        if (waveSkin) {
          settings.skin = waveSkin;
          saveSettings();
          applyWeaponSkin(assets, waveSkin);
          const skinNames = { chrome: t('skinNameChrome'), toxic: t('skinNameToxic'), gold: t('skinNameGold') };
          showStreakBanner(t('skinEquipped', { skin: skinNames[waveSkin] }));
        }

        // Mutador cada 3 oleadas a partir de la 4 (4, 7, 10...)
        if (lastWave >= 4 && (lastWave - 4) % 3 === 0) {
          const muts = ['overcharge', 'swarm', 'acid_fog'];
          const chosen = muts[Math.floor(Math.random() * muts.length)];
          enemyMgr.mutator = chosen;
          const mutLabel = chosen === 'overcharge' ? t('mutOvercharge') : chosen === 'swarm' ? t('mutSwarm') : t('mutAcidFog');
          showStreakBanner(t('mutatorBanner', { mut: mutLabel }));
        } else {
          enemyMgr.mutator = null;
        }

        // Anomalía climática aleatoria entre oleadas (~60% despejado, 40% anomalías; bombardeo desde oleada 4)
        const weatherPool = ['clear', 'clear', 'clear', 'clear', 'clear', 'clear', 'rain', 'storm', 'ash'];
        if (lastWave >= 4) weatherPool.push('bomb');
        activeWeather = weatherPool[Math.floor(Math.random() * weatherPool.length)];
        lightningCooldown = activeWeather === 'storm' ? 1.5 + Math.random() * 3.5 : 0;
        bombCooldown = activeWeather === 'bomb' ? 2.5 + Math.random() * 2.5 : 0;
        pendingBomb = null;
        renderer.setWeather(activeWeather);
        audio.setWeatherRain(activeWeather === 'rain' || activeWeather === 'storm');
        if (activeWeather !== 'clear') {
          const wKey = activeWeather === 'storm'
            ? 'weatherStorm'
            : activeWeather === 'ash'
              ? 'weatherAsh'
              : activeWeather === 'bomb'
                ? 'weatherBomb'
                : 'weatherRain';
          showCallout(t(wKey), 'legs');
        }

        // Mini-Jefe de sector cada 5 oleadas (5, 10, 15...)
        if (lastWave % 5 === 0) {
          if (enemyMgr.spawnBoss(grid, player, lastWave)) {
            audio.playBossRoar();
            showStreakBanner(t('bossWave', { sector: t(`sec${getSector(player.x, player.y).index}`) }));
          }
        }

        if (lastWave % 3 === 0) {
          if (enemyMgr.spawnBeacon(grid, player)) {
            showStreakBanner(t('beaconWave', { wave: lastWave }));
          }
          openUpgradeModal();
        } else if (lastWave % 5 !== 0) {
          showCallout(t('waveNext', { wave: lastWave }), 'pickup');
        }
      }
    }
    const simMs = performance.now() - tSim0;
    const tRen0 = performance.now();
    renderFrame(dt);
    const renMs = performance.now() - tRen0;
    if (renderer.showDebug) {
      renderer.debugInfo = `${APP_VERSION} | ${renderer.width}x${renderer.height} | sim:${simMs.toFixed(1)}ms ren:${renMs.toFixed(1)}ms | E:${enemyMgr.countActiveEnemies()} | ${player.x.toFixed(1)},${player.y.toFixed(1)}`;
    }
  }
  requestAnimationFrame(loop);
}

applySettingsToEngine();
refreshLanguageUi();
enemyMgr.reset();
renderFrame(0.016);
requestAnimationFrame(loop);

let deferredPwaPrompt = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPwaPrompt = e;
  btnInstallPwa.classList.remove('hidden');
});

window.addEventListener('appinstalled', () => {
  deferredPwaPrompt = null;
  btnInstallPwa.classList.add('hidden');
});

btnInstallPwa.addEventListener('click', async () => {
  if (!deferredPwaPrompt) return;
  deferredPwaPrompt.prompt();
  await deferredPwaPrompt.userChoice.catch(() => {});
  deferredPwaPrompt = null;
  btnInstallPwa.classList.add('hidden');
});

function applySwUpdate(worker) {
  if (!worker) return;
  worker.postMessage({ type: 'SKIP_WAITING' });
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloadingForUpdate) return;
    reloadingForUpdate = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      swReg = reg;
      if (reg.waiting && btnUpdatePwa) {
        btnUpdatePwa.textContent = t('btnUpdateReady');
      }
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            if (btnUpdatePwa) btnUpdatePwa.textContent = t('btnUpdateReady');
            showCallout(t('updateReadyCallout'), 'pickup');
          }
        });
      });
    }).catch(() => {});
  });
}

if (btnUpdatePwa) {
  const inIframe = (() => { try { return window.self !== window.top; } catch { return true; } })();
  const isStandalonePwa = Boolean(
    window.matchMedia?.('(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)').matches ||
    navigator?.standalone === true
  );
  if (inIframe || !isStandalonePwa) {
    btnUpdatePwa.classList.add('hidden');
  }
  btnUpdatePwa.addEventListener('click', async () => {
    if (!('serviceWorker' in navigator)) {
      window.location.reload();
      return;
    }
    btnUpdatePwa.textContent = t('btnUpdateChecking');
    try {
      const reg = swReg || (await navigator.serviceWorker.getRegistration('./sw.js')) || (await navigator.serviceWorker.getRegistration());
      if (reg) {
        await reg.update();
        if (reg.waiting) {
          btnUpdatePwa.textContent = t('btnUpdateApplying');
          applySwUpdate(reg.waiting);
          return;
        }
        if (reg.installing) {
          btnUpdatePwa.textContent = t('btnUpdateDownloading');
          reg.installing.addEventListener('statechange', () => {
            if (reg.installing && reg.installing.state === 'installed') {
              applySwUpdate(reg.waiting || reg.installing);
            }
          });
          return;
        }
      }
      btnUpdatePwa.textContent = t('btnUpdated', { ver: APP_VERSION });
      setTimeout(() => {
        btnUpdatePwa.textContent = t('btnUpdatePwa', { ver: APP_VERSION });
      }, 2200);
    } catch {
      window.location.reload();
    }
  });
}
