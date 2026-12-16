/**
 * Mapa toroidal 64x64 sobre Uint8Array y utilidades de espacio continuo.
 */

export const MAP_SIZE = 64;
export const MAP_MASK = 63;
export const HALF_MAP = 32;
export const DESTRUCTIBLE_WALL = 4;
export const ELECTRIC_BOX = 5;

const SECTORS = [
  { index: 0, code: 'SEC-A', name: 'INDUSTRIAL' },
  { index: 1, code: 'SEC-B', name: 'LABORATORIO' },
  { index: 2, code: 'SEC-C', name: 'SUBTERRÁNEO' },
  { index: 3, code: 'SEC-D', name: 'ARMERÍA' },
];

/**
 * Devuelve el sector temático (0..3) según cuadrante de 32x32.
 */
export function getSector(x, y) {
  const wx = wrapCoord(x);
  const wy = wrapCoord(y);
  const idx = (wx >= HALF_MAP ? 1 : 0) | (wy >= HALF_MAP ? 2 : 0);
  return SECTORS[idx];
}

/**
 * Comprueba línea de visión libre de muros entre dos puntos toroidales.
 */
export function hasLineOfSight(grid, x1, y1, x2, y2) {
  const dx = toroidalDelta(x1, x2);
  const dy = toroidalDelta(y1, y2);
  const dist = Math.hypot(dx, dy);
  if (dist < 0.2) return true;
  const steps = Math.ceil(dist * 4);
  const sx = dx / steps;
  const sy = dy / steps;
  let cx = x1;
  let cy = y1;
  for (let i = 1; i < steps; i++) {
    cx = wrapCoord(cx + sx);
    cy = wrapCoord(cy + sy);
    if (getCell(grid, Math.floor(cx), Math.floor(cy)) > 0) return false;
  }
  return true;
}

/**
 * Envuelve una coordenada continua al rango [0, 64).
 * @param {number} v
 * @returns {number}
 */
export function wrapCoord(v) {
  const r = v % MAP_SIZE;
  return r < 0 ? r + MAP_SIZE : r;
}

/**
 * Envuelve un índice de celda entero al rango [0, 63].
 * @param {number} i
 * @returns {number}
 */
export function wrapCell(i) {
  return i & MAP_MASK;
}

/**
 * Diferencia toroidal mínima con signo desde `from` hacia `to` en [-32, 32].
 * @param {number} from
 * @param {number} to
 * @returns {number}
 */
export function toroidalDelta(from, to) {
  let d = to - from;
  if (d > HALF_MAP) d -= MAP_SIZE;
  else if (d < -HALF_MAP) d += MAP_SIZE;
  return d;
}

/**
 * Distancia toroidal al cuadrado entre dos puntos.
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @returns {number}
 */
export function toroidalDistSq(x1, y1, x2, y2) {
  const dx = toroidalDelta(x1, x2);
  const dy = toroidalDelta(y1, y2);
  return dx * dx + dy * dy;
}

/**
 * Lee el valor de celda en el mapa toroidal.
 * @param {Uint8Array} grid
 * @param {number} cx
 * @param {number} cy
 * @returns {number}
 */
export function getCell(grid, cx, cy) {
  return grid[((cy & MAP_MASK) << 6) | (cx & MAP_MASK)];
}

/**
 * PRNG determinista rápido (Mulberry32) para generar mapas reproducibles.
 * @param {number} seed
 * @returns {function(): number}
 */
function createRng(seed) {
  let s = seed >>> 0;
  return function next() {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Genera un mapa toroidal 64x64 con bloques de edificios, pasillos y pilares
 * sin encerrar áreas (siempre conectado para Flow Field y kiting).
 * @param {number} [seed=1337]
 * @returns {Uint8Array}
 */
export function generateMap(seed = 1337) {
  const grid = new Uint8Array(MAP_SIZE * MAP_SIZE);
  const rng = createRng(seed);

  // Grilla de manzanas cada 8 celdas dejando calles abiertas de 3-4 celdas
  for (let by = 0; by < MAP_SIZE; by += 8) {
    for (let bx = 0; bx < MAP_SIZE; bx += 8) {
      // Zona central de spawn libre alrededor de (32, 32)
      if (bx >= 24 && bx <= 32 && by >= 24 && by <= 32) {
        // Solo unos pilares tácticos en las esquinas
        if (bx === 24 && by === 24) {
          grid[(26 << 6) | 26] = 2;
          grid[(26 << 6) | 38] = 2;
          grid[(38 << 6) | 26] = 2;
          grid[(38 << 6) | 38] = 2;
        }
        continue;
      }

      const roll = rng();
      const sectorWallBase = (bx >= 32 ? 1 : 0) | (by >= 32 ? 2 : 0);
      const wallType = (sectorWallBase % 3) + 1;

      if (roll < 0.55) {
        // Edificio hueco con puertas y algunos muros agrietados destruibles (tipo 4)
        for (let dy = 1; dy <= 4; dy++) {
          for (let dx = 1; dx <= 4; dx++) {
            const isBorder = dy === 1 || dy === 4 || dx === 1 || dx === 4;
            const isDoor = (dx === 2 || dx === 3) && (dy === 1 || dy === 4) ||
                           (dy === 2 || dy === 3) && (dx === 1 || dx === 4);
            if (isBorder && !isDoor) {
              grid[((by + dy) << 6) | (bx + dx)] = wallType;
            } else if (isDoor && rng() < 0.28) {
              grid[((by + dy) << 6) | (bx + dx)] = DESTRUCTIBLE_WALL;
            }
          }
        }
      } else if (roll < 0.85) {
        // Par de pilares o muro en L para cobertura
        grid[((by + 2) << 6) | (bx + 2)] = wallType;
        grid[((by + 2) << 6) | (bx + 3)] = rng() < 0.35 ? DESTRUCTIBLE_WALL : wallType;
        grid[((by + 3) << 6) | (bx + 2)] = rng() < 0.30 ? ELECTRIC_BOX : wallType;
        grid[((by + 5) << 6) | (bx + 5)] = (wallType % 3) + 1;
      }
      // El resto queda como plaza abierta
    }
  }

  // Asegurar que la celda inicial del jugador (32, 32) esté despejada
  for (let y = 30; y <= 34; y++) {
    for (let x = 30; x <= 34; x++) {
      grid[(y << 6) | x] = 0;
    }
  }

  return grid;
}
