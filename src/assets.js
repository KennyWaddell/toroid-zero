/**
 * Generación procedural de texturas (64x64) y sprites en offscreen canvas
 * convertidos a Uint32Array para lectura directa en el framebuffer.
 */

export const TEX_SIZE = 64;
export const WEAPON_W = 80;
export const WEAPON_H = 64;

/**
 * Crea un canvas offscreen y extrae su buffer como Uint32Array.
 * @param {number} w
 * @param {number} h
 * @param {function(CanvasRenderingContext2D, number, number): void} drawFn
 * @returns {Uint32Array}
 */
function buildBuffer(w, h, drawFn) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  drawFn(ctx, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  return new Uint32Array(img.data.buffer);
}

/**
 * Marca píxeles opacos dentro de un rectángulo con alpha=254 (0xFE) como Fullbright
 * para que brillen en la oscuridad sin depender de paleta indexada.
 */
function markFullbrightRect(buf, w, x0, y0, x1, y1) {
  for (let y = y0; y <= y1; y++) {
    const row = y * w;
    for (let x = x0; x <= x1; x++) {
      const px = buf[row + x];
      if ((px >>> 24) > 0) {
        buf[row + x] = ((px & 0x00ffffff) | 0xfe000000) >>> 0;
      }
    }
  }
}

/**
 * Genera texturas de muros: 1 = Ladrillo oscuro, 2 = Concreto, 3 = Metal oxidado.
 */
function createWallTextures() {
  const tex1 = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx, w, h) => {
    ctx.fillStyle = '#3c1e1e';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 8) {
      const offset = (y / 8) % 2 === 0 ? 0 : 8;
      ctx.fillStyle = '#241212';
      ctx.fillRect(0, y, w, 1);
      for (let x = offset; x < w; x += 16) {
        ctx.fillRect(x, y, 1, 8);
        ctx.fillStyle = ((x + y) % 32 === 0) ? '#4f2828' : '#351a1a';
        ctx.fillRect(x + 2, y + 2, 12, 5);
        ctx.fillStyle = '#241212';
      }
    }
    // Manchas de humedad
    ctx.fillStyle = 'rgba(10, 5, 5, 0.35)';
    ctx.fillRect(10, 36, 18, 28);
    ctx.fillRect(42, 44, 12, 20);
  });

  const tex2 = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx, w, h) => {
    ctx.fillStyle = '#3a4048';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#2c3138';
    ctx.fillRect(0, 31, w, 2);
    ctx.fillRect(31, 0, 2, h);
    // Ruido sutil de concreto
    for (let i = 0; i < 160; i++) {
      const rx = (i * 37) & 63;
      const ry = (i * 53) & 63;
      ctx.fillStyle = i % 2 === 0 ? '#474e58' : '#282c32';
      ctx.fillRect(rx, ry, 2, 2);
    }
  });

  const tex3 = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx, w, h) => {
    ctx.fillStyle = '#322b25';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#4c3422';
    ctx.fillRect(4, 4, 56, 56);
    ctx.fillStyle = '#26201c';
    ctx.fillRect(8, 8, 48, 48);
    // Franja de advertencia industrial
    ctx.fillStyle = '#8a621a';
    for (let x = 0; x < w; x += 16) {
      ctx.fillRect(x, 28, 8, 6);
    }
    // Remaches
    ctx.fillStyle = '#6c727a';
    for (let x = 6; x < w; x += 16) {
      ctx.fillRect(x, 6, 2, 2);
      ctx.fillRect(x, 56, 2, 2);
    }
  });

  // Textura 4: Muro agrietado destruible
  const tex4 = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx, w, h) => {
    ctx.fillStyle = '#4a3f38';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#332b26';
    ctx.fillRect(4, 4, 56, 56);
    ctx.fillStyle = '#140f0d';
    for (let i = 0; i < 42; i++) {
      ctx.fillRect(10 + i, 12 + ((i * 5) % 36), 3, 4);
      ctx.fillRect(52 - i, 18 + ((i * 3) % 34), 2, 3);
    }
    ctx.fillStyle = '#d97706';
    ctx.fillRect(0, 0, w, 3);
  });

  // Textura 5: Caja eléctrica de pared (Fullbright cyan)
  const tex5 = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx, w, h) => {
    ctx.fillStyle = '#28303b';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(14, 14, 36, 36);
    ctx.fillStyle = '#eab308';
    ctx.fillRect(14, 14, 36, 3);
    ctx.fillRect(14, 47, 36, 3);
    // Rayo eléctrico central
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(30, 20, 8, 10);
    ctx.fillRect(26, 28, 12, 6);
    ctx.fillRect(28, 34, 8, 10);
  });
  markFullbrightRect(tex5, TEX_SIZE, 25, 20, 39, 44);

  // 4 pisos temáticos por sector (A: Industrial, B: Laboratorio, C: Subterráneo, D: Armería)
  const floorA = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx, w, h) => {
    ctx.fillStyle = '#1d1c1a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#121110';
    ctx.fillRect(0, 0, w, 2);
    ctx.fillRect(0, 0, 2, h);
    for (let i = 0; i < 120; i++) {
      ctx.fillStyle = i % 3 === 0 ? '#2b2824' : '#161513';
      ctx.fillRect((i * 41) & 63, (i * 29) & 63, 2, 1);
    }
  });

  const floorB = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx, w, h) => {
    ctx.fillStyle = '#252c35';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1a2027';
    ctx.fillRect(0, 0, w, 2);
    ctx.fillRect(0, 0, 2, h);
    ctx.fillRect(0, 32, w, 1);
    ctx.fillRect(32, 0, 1, h);
  });

  const floorC = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx, w, h) => {
    ctx.fillStyle = '#161b24';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#0e1218';
    ctx.fillRect(0, 16, w, 2);
    ctx.fillRect(0, 48, w, 2);
    ctx.fillStyle = '#232c3b';
    ctx.fillRect(10, 20, 12, 8);
    ctx.fillRect(38, 52, 14, 6);
  });

  const floorD = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx, w, h) => {
    ctx.fillStyle = '#241c1a';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#14100f';
    for (let y = 0; y < h; y += 8) ctx.fillRect(0, y, w, 1);
    for (let x = 0; x < w; x += 8) ctx.fillRect(x, 0, 1, h);
  });

  return { walls: [null, tex1, tex2, tex3, tex4, tex5], floors: [floorA, floorB, floorC, floorD] };
}

/**
 * Dibuja un zombie procedural con silueta clara de cabeza (0-24%), torso (24-66%) y piernas (66-100%).
 */
function createZombieSprite(palette) {
  const buf = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx) => {
    // Cabeza (y: 2..16 -> ~24% superior)
    ctx.fillStyle = palette.skin;
    ctx.fillRect(25, 3, 14, 13);
    ctx.fillStyle = palette.skinShade;
    ctx.fillRect(25, 12, 14, 4);
    // Ojos brillantes para facilitar apuntar headshot en la niebla
    ctx.fillStyle = palette.eyes;
    ctx.fillRect(28, 7, 3, 2);
    ctx.fillRect(33, 7, 3, 2);
    // Boca ensangrentada
    ctx.fillStyle = '#7f1d1d';
    ctx.fillRect(29, 12, 6, 2);

    // Cuello y Torso (y: 16..42 -> ~24%-66%)
    ctx.fillStyle = palette.shirt;
    ctx.fillRect(19, 16, 26, 25);
    ctx.fillStyle = palette.shirtShade;
    ctx.fillRect(19, 34, 26, 7);
    // Sangre o núcleo brillante en el pecho
    ctx.fillStyle = palette.chestMark || '#991b1b';
    ctx.fillRect(26, 21, 10, 9);

    // Brazos extendidos hacia adelante
    ctx.fillStyle = palette.skin;
    ctx.fillRect(12, 18, 7, 16);
    ctx.fillRect(45, 18, 7, 16);
    ctx.fillStyle = '#7f1d1d';
    ctx.fillRect(12, 31, 7, 4);
    ctx.fillRect(45, 31, 7, 4);

    // Piernas (y: 41..62 -> ~66%-100%)
    ctx.fillStyle = palette.pants;
    ctx.fillRect(21, 41, 9, 20);
    ctx.fillRect(34, 41, 9, 20);
    // Botas y sombra de contacto en el suelo
    ctx.fillStyle = '#18181b';
    ctx.fillRect(20, 58, 10, 4);
    ctx.fillRect(34, 58, 10, 4);
    ctx.fillStyle = '#09090b';
    ctx.fillRect(18, 62, 28, 2);
  });

  // Ojos Fullbright (alpha = 254)
  markFullbrightRect(buf, TEX_SIZE, 28, 7, 35, 8);
  if (palette.fullbrightChest) {
    markFullbrightRect(buf, TEX_SIZE, 26, 21, 35, 29);
  }
  return buf;
}

function createCrawlerSprite() {
  const buf = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx) => {
    // Sombra firme pegada al suelo (y: 61..63)
    ctx.fillStyle = '#09090b';
    ctx.fillRect(10, 61, 44, 3);

    // Torso encorvado reptando sobre el suelo
    ctx.fillStyle = '#450a0a';
    ctx.fillRect(18, 49, 28, 12);
    ctx.fillStyle = '#991b1b';
    ctx.fillRect(24, 51, 16, 7);

    // Brazos largos doblados apoyados en el piso
    ctx.fillStyle = '#5c7c4a';
    ctx.fillRect(8, 50, 10, 5);
    ctx.fillRect(8, 54, 6, 8);
    ctx.fillRect(46, 50, 10, 5);
    ctx.fillRect(50, 54, 6, 8);

    // Cabeza agachada al frente
    ctx.fillStyle = '#6b8e58';
    ctx.fillRect(25, 39, 14, 12);
    ctx.fillStyle = '#ff2a4b';
    ctx.fillRect(27, 43, 3, 2);
    ctx.fillRect(34, 43, 3, 2);
  });
  markFullbrightRect(buf, TEX_SIZE, 27, 43, 36, 44);
  return buf;
}

function createFlyerSprite() {
  const buf = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx) => {
    // Alas extendidas de murciélago mutante
    ctx.fillStyle = '#312e81';
    ctx.fillRect(4, 16, 18, 14);
    ctx.fillRect(42, 16, 18, 14);
    ctx.fillStyle = '#4c1d95';
    ctx.fillRect(8, 22, 14, 10);
    ctx.fillRect(42, 22, 14, 10);
    ctx.fillStyle = '#1e1b4b';
    ctx.fillRect(2, 14, 6, 6);
    ctx.fillRect(56, 14, 6, 6);

    // Torso cadavérico suspendido
    ctx.fillStyle = '#5b21b6';
    ctx.fillRect(24, 20, 16, 20);
    ctx.fillStyle = '#be185d';
    ctx.fillRect(28, 24, 8, 9);

    // Cabeza con ojos fullbright cian
    ctx.fillStyle = '#475569';
    ctx.fillRect(25, 10, 14, 12);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(27, 14, 3, 3);
    ctx.fillRect(34, 14, 3, 3);

    // Garras colgando
    ctx.fillStyle = '#334155';
    ctx.fillRect(26, 40, 3, 8);
    ctx.fillRect(35, 40, 3, 8);
  });
  markFullbrightRect(buf, TEX_SIZE, 27, 14, 36, 16);
  markFullbrightRect(buf, TEX_SIZE, 28, 24, 35, 32);
  return buf;
}

function createAllySprite() {
  const buf = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx) => {
    // Casco táctico
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(24, 2, 16, 13);
    // Visor azul neón Fullbright
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(27, 7, 10, 3);
    // Chaleco táctico
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(19, 16, 26, 25);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(22, 20, 20, 16);
    // Brazos y AK-47 en mano (guardamanos madera + cargador curvo)
    ctx.fillStyle = '#334155';
    ctx.fillRect(13, 20, 6, 14);
    ctx.fillRect(45, 20, 6, 14);
    ctx.fillStyle = '#111827';
    ctx.fillRect(32, 26, 24, 4);
    ctx.fillStyle = '#78350f';
    ctx.fillRect(38, 26, 10, 4);
    ctx.fillStyle = '#451a03';
    ctx.fillRect(39, 30, 4, 8);
    // Pantalones tácticos y sombra en el suelo
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(21, 41, 9, 21);
    ctx.fillRect(34, 41, 9, 21);
    ctx.fillStyle = '#09090b';
    ctx.fillRect(18, 62, 28, 2);
  });
  markFullbrightRect(buf, TEX_SIZE, 27, 7, 36, 9);
  return buf;
}

function createPickupSprites() {
  const ammo = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx) => {
    ctx.fillStyle = '#3f3a21';
    ctx.fillRect(18, 34, 28, 22);
    ctx.fillStyle = '#ca8a04';
    ctx.fillRect(20, 36, 24, 5);
    ctx.fillStyle = '#fde047';
    ctx.fillRect(24, 45, 4, 8);
    ctx.fillRect(30, 45, 4, 8);
    ctx.fillRect(36, 45, 4, 8);
  });

  const medkit = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx) => {
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(18, 34, 28, 22);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(18, 52, 28, 4);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(29, 38, 6, 14);
    ctx.fillRect(25, 42, 14, 6);
  });

  const grenade = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx) => {
    // Granada de fragmentación M67
    ctx.fillStyle = '#365314';
    ctx.fillRect(24, 34, 16, 18);
    ctx.fillStyle = '#4d7c0f';
    ctx.fillRect(26, 36, 12, 12);
    // Cuadrícula de fragmentación
    ctx.fillStyle = '#1a2e05';
    ctx.fillRect(24, 41, 16, 2);
    ctx.fillRect(31, 34, 2, 18);
    // Espoleta / anilla
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(29, 29, 6, 5);
    ctx.fillStyle = '#eab308';
    ctx.fillRect(35, 29, 4, 4);
  });

  const barrel = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx) => {
    // Barril explosivo rojo con franja amarilla
    ctx.fillStyle = '#991b1b';
    ctx.fillRect(20, 24, 24, 38);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(22, 26, 16, 34);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(20, 38, 24, 6);
    ctx.fillStyle = '#450a0a';
    ctx.fillRect(20, 24, 24, 3);
    ctx.fillRect(20, 59, 24, 3);
  });

  const lamp = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx) => {
    // Farola oxidada con foco ámbar
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(30, 14, 4, 48);
    ctx.fillRect(26, 56, 12, 6);
    ctx.fillStyle = '#334155';
    ctx.fillRect(24, 10, 16, 6);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(27, 14, 10, 5);
  });

  const crate = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx) => {
    // Caja de madera / barricada
    ctx.fillStyle = '#451a03';
    ctx.fillRect(16, 30, 32, 32);
    ctx.fillStyle = '#78350f';
    ctx.fillRect(19, 33, 26, 26);
    ctx.fillStyle = '#451a03';
    ctx.fillRect(19, 44, 26, 3);
    ctx.fillRect(30, 33, 3, 26);
  });

  const rocket = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx) => {
    // Cohete en vuelo
    ctx.fillStyle = '#3f6212';
    ctx.fillRect(26, 26, 12, 12);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(28, 36, 8, 8);
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(30, 38, 4, 6);
  });

  const acid = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx) => {
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(25, 25, 14, 14);
    ctx.fillStyle = '#bef264';
    ctx.fillRect(28, 28, 8, 8);
  });
  markFullbrightRect(acid, TEX_SIZE, 25, 25, 38, 38);

  const beacon = buildBuffer(TEX_SIZE, TEX_SIZE, (ctx) => {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(18, 32, 28, 28);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(22, 36, 20, 12);
    ctx.fillStyle = '#fbbf24';
    ctx.fillRect(28, 18, 8, 14);
  });
  markFullbrightRect(beacon, TEX_SIZE, 22, 18, 41, 48);

  return { ammo, medkit, grenade, barrel, lamp, crate, rocket, acid, beacon };
}

function createWeaponSprites() {
  // Cuchillo de combate (80x64)
  const knife = buildBuffer(WEAPON_W, WEAPON_H, (ctx) => {
    // Hoja metálica en diagonal
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(46, 10);
    ctx.lineTo(54, 14);
    ctx.lineTo(44, 42);
    ctx.lineTo(36, 38);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#64748b';
    ctx.fillRect(42, 16, 4, 22);

    // Guarda y mango
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(32, 38, 16, 4);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(34, 42, 10, 22);
  });

  // Desert Eagle (80x64) centrada en X=40 para ADS limpio
  const deagle = buildBuffer(WEAPON_W, WEAPON_H, (ctx) => {
    // Cañón / corredera cromada
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(32, 20, 16, 20);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(34, 20, 12, 6);
    // Mira delantera y trasera
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(39, 17, 2, 3);
    ctx.fillStyle = '#334155';
    ctx.fillRect(33, 21, 3, 2);
    ctx.fillRect(44, 21, 3, 2);
    // Parte inferior del armazón
    ctx.fillStyle = '#475569';
    ctx.fillRect(33, 36, 14, 10);
    // Empuñadura
    ctx.fillStyle = '#111827';
    ctx.fillRect(34, 46, 12, 18);
  });

  // AK-47 (80x64)
  const ak47 = buildBuffer(WEAPON_W, WEAPON_H, (ctx) => {
    // Cañón y punto de mira
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(37, 10, 6, 22);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(39, 8, 2, 3);
    // Guardamanos de madera
    ctx.fillStyle = '#78350f';
    ctx.fillRect(34, 24, 12, 16);
    ctx.fillStyle = '#92400e';
    ctx.fillRect(35, 26, 10, 12);
    // Cajón de mecanismos
    ctx.fillStyle = '#374151';
    ctx.fillRect(33, 38, 14, 16);
    // Cargador curvo característico
    ctx.fillStyle = '#451a03';
    ctx.fillRect(36, 52, 8, 12);
  });

  // Escopeta de combate (80x64)
  const shotgun = buildBuffer(WEAPON_W, WEAPON_H, (ctx) => {
    // Doble tubo: cañón + depósito inferior
    ctx.fillStyle = '#334155';
    ctx.fillRect(34, 14, 12, 24);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(37, 12, 6, 6);
    // Corredera / bomba acanalada
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(32, 28, 16, 14);
    ctx.fillStyle = '#475569';
    ctx.fillRect(32, 31, 16, 2);
    ctx.fillRect(32, 36, 16, 2);
    // Cajón y culata
    ctx.fillStyle = '#111827';
    ctx.fillRect(33, 42, 14, 22);
  });

  // Francotirador AWP (80x64)
  const sniper = buildBuffer(WEAPON_W, WEAPON_H, (ctx) => {
    // Cuerpo verde oliva y cañón largo
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(38, 6, 4, 28);
    // Mira telescópica
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(35, 18, 10, 14);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(37, 20, 6, 4);
    // Culata verde táctico
    ctx.fillStyle = '#365314';
    ctx.fillRect(34, 34, 12, 30);
    ctx.fillStyle = '#1a2e05';
    ctx.fillRect(36, 48, 8, 16);
  });

  // Lanzacohetes RPG (80x64)
  const rpg = buildBuffer(WEAPON_W, WEAPON_H, (ctx) => {
    // Tubo lanzador
    ctx.fillStyle = '#3f6212';
    ctx.fillRect(31, 16, 18, 48);
    ctx.fillStyle = '#1a2e05';
    ctx.fillRect(33, 18, 14, 44);
    // Ojiva frontal
    ctx.fillStyle = '#365314';
    ctx.fillRect(34, 6, 12, 12);
    ctx.fillStyle = '#ca8a04';
    ctx.fillRect(37, 4, 6, 4);
  });

  return { knife, deagle, ak47, shotgun, sniper, rpg };
}

/**
 * Inicializa todos los assets procedurales en memoria.
 */
export function createAssets() {
  const envTextures = createWallTextures();
  const walls = envTextures.walls;
  const floors = envTextures.floors;
  const walker = createZombieSprite({
    skin: '#6b8e58',
    skinShade: '#4a663b',
    eyes: '#ff3b3b',
    shirt: '#374151',
    shirtShade: '#1f2937',
    pants: '#1e293b',
  });
  const runner = createZombieSprite({
    skin: '#9ca3af',
    skinShade: '#6b7280',
    eyes: '#fef08a',
    shirt: '#7f1d1d',
    shirtShade: '#450a0a',
    pants: '#171717',
  });
  const shadow = createZombieSprite({
    skin: '#18181b',
    skinShade: '#09090b',
    eyes: '#e879f9',
    shirt: '#111827',
    shirtShade: '#030712',
    pants: '#09090b',
  });
  const spitter = createZombieSprite({
    skin: '#365314',
    skinShade: '#1a2e05',
    eyes: '#84cc16',
    shirt: '#14532d',
    shirtShade: '#052e16',
    pants: '#1c1917',
    chestMark: '#4ade80',
    fullbrightChest: true,
  });
  const boomer = createZombieSprite({
    skin: '#92400e',
    skinShade: '#78350f',
    eyes: '#fde047',
    shirt: '#b45309',
    shirtShade: '#78350f',
    pants: '#292524',
    chestMark: '#f59e0b',
    fullbrightChest: true,
  });
  const crawler = createCrawlerSprite();
  const flyer = createFlyerSprite();
  const kenny = createAllySprite();
  const pickups = createPickupSprites();
  const baseWeapons = createWeaponSprites();
  const weapons = {
    knife: new Uint32Array(baseWeapons.knife),
    deagle: new Uint32Array(baseWeapons.deagle),
    ak47: new Uint32Array(baseWeapons.ak47),
    shotgun: new Uint32Array(baseWeapons.shotgun),
    sniper: new Uint32Array(baseWeapons.sniper),
    rpg: new Uint32Array(baseWeapons.rpg),
  };

  return {
    walls,
    floors,
    sprites: {
      walker,
      runner,
      shadow,
      spitter,
      boomer,
      crawler,
      flyer,
      kenny,
      ammo: pickups.ammo,
      medkit: pickups.medkit,
      grenade: pickups.grenade,
      barrel: pickups.barrel,
      lamp: pickups.lamp,
      crate: pickups.crate,
      rocket: pickups.rocket,
      acid: pickups.acid,
      beacon: pickups.beacon,
    },
    baseWeapons,
    weapons,
  };
}

/**
 * Aplica una skin de paleta sobre los sprites base de armas en O(W*H) al cambiar ajuste.
 */
export function applyWeaponSkin(assets, skinName) {
  const keys = Object.keys(assets.baseWeapons);
  for (let k = 0; k < keys.length; k++) {
    const name = keys[k];
    const src = assets.baseWeapons[name];
    const dst = assets.weapons[name];
    for (let i = 0; i < src.length; i++) {
      const px = src[i];
      if ((px >>> 24) === 0 || skinName === 'standard') {
        dst[i] = px;
        continue;
      }
      const r = px & 0xff;
      const g = (px >>> 8) & 0xff;
      const b = (px >>> 16) & 0xff;
      const lum = (r * 0.3 + g * 0.59 + b * 0.11) | 0;
      let nr = r;
      let ng = g;
      let nb = b;
      if (skinName === 'chrome') {
        nr = Math.min(255, lum + 55);
        ng = Math.min(255, lum + 60);
        nb = Math.min(255, lum + 70);
      } else if (skinName === 'gold') {
        nr = Math.min(255, (lum * 1.45 + 45) | 0);
        ng = Math.min(255, (lum * 1.15 + 25) | 0);
        nb = Math.min(255, (lum * 0.35) | 0);
      } else if (skinName === 'toxic') {
        nr = Math.min(255, (lum * 0.4) | 0);
        ng = Math.min(255, (lum * 1.4 + 40) | 0);
        nb = Math.min(255, (lum * 0.45) | 0);
      }
      dst[i] = (0xff000000 | (nb << 16) | (ng << 8) | nr) >>> 0;
    }
  }
}
