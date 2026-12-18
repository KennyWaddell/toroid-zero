# TOROID ZERO

![TOROID ZERO Banner](assets/banner.jpg)

FPS de supervivencia zombie **2.5D** construido en **Vanilla HTML5, CSS3 y JavaScript (ES6+)** sin dependencias externas ni bundlers, diseñado para correr fluido incluso en hardware modesto.

## Jugar Online (GitHub Pages e Itch.io)

Puedes jugarlo directamente desde el navegador (PC o móvil) en:
- **GitHub Pages (PWA)**: **[https://kennywaddell.github.io/toroid-zero/](https://kennywaddell.github.io/toroid-zero/)**
- **Itch.io**: **[https://kennywaddell.itch.io/toroid-zero](https://kennywaddell.itch.io/toroid-zero)**

### Instalar como App (PWA)
- **Android (Chrome)**: Abre el enlace de GitHub Pages, pulsa el botón **`INSTALAR APP (PWA)`** en el menú inicial (o en el menú `⋮` del navegador → *Instalar aplicación* / *Añadir a pantalla de inicio*). Se abrirá en pantalla completa y modo horizontal, y funcionará **sin internet**.
- **iOS (Safari)**: Abre el enlace → icono **Compartir** → *Añadir a pantalla de inicio*.

## Características Principales

- **Motor Raycasting 2.5D por Framebuffer**: Renderizado directo sobre `Uint32Array` (`240×150`, `320×200` o `480×300` configurable, escalado *pixel-perfect*) con una única llamada `putImageData()` por frame.
- **Menú de Ajustes y Modo PC Antigua (`O`)**: Permite activar/desactivar *Floor Casting*, *Dithering Bayer 4×4*, partículas/sangre y *Scanlines CRT*, además de ajustar resolución, sensibilidad, volumen y *skins* de armas desbloqueables por oleada (`localStorage`).
- **PWA, Bilingüe (ES/EN) y Controles Táctiles (Móvil)**: Instalable como app offline en Android; selector de idioma **Español / Inglés**, joystick virtual panorámico sin bordes negros, **doble toque derecho para Zoom (ADS)**, **vibración háptica** opcional y **auto-disparo** opcional.
- **Anomalías Climáticas Dinámicas**: Lluvia toroidal, tormentas eléctricas con relámpagos y truenos procedurales, lluvia de cenizas, bombardeos de sector telegrafiados con cráteres y zombies incendiados (*DoT* con sinergia climática).
- **Niebla + Dithering Bayer 4×4 + Múltiples LUTs**: 3 tablas de iluminación (Normal, Carmesí a las 50 bajas y Peligro con baja salud), *Floor Casting* por sectores, bordes oscurecidos, sangre y cráteres persistentes, trazadoras/casquillos, explosiones 3D (naranja y PEM cian), píxeles *fullbright* y *muzzle flash*.
- **Espacio Toroidal Continuo (`64×64`) en 4 Sectores**: Mapa sin bordes dividido en 4 zonas temáticas (`SEC-A..D`) con muros agrietados destruibles, cajas eléctricas aturdidoras, balizas de suministros cada 3 oleadas y eco acústico en pasillos (`SEC-C`).
- **Modos de Juego, Recarga Activa y Mejoras**: Modos **Normal**, **Apagón** (`MAX_DEPTH = 6`), **Gun Game** y **Extremo** (sin mira, sin minimapa, sin granadas, `1.5×` daño recibido), más **Recarga Activa (`+25%` daño)**, retroceso/dispersión realista y **20 mejoras pasivas** elegibles cada 3 oleadas.
- **IA con Flow Field Local (BFS) + Aliado Temporal "KENNY / JOSHUA"**: Hordas sin atascos (*Object Pooling*) y refuerzo aliado con AK-47 durante 35 segundos (60s de enfriamiento) al alcanzar 100 bajas, racha x25 o salud ≤ 30%.
- **Audio y Música Dubstep Reactiva (Web Audio API)**: Efectos espacializados (`StereoPannerNode`) y música *dark dubstep* a 140 BPM que intensifica *hi-hats* y filtro al correr o en racha.
- **Zonas de Impacto y Finisher**:
  - **Headshot**: `3.2×` de daño + puntuación extra y racha crítica.
  - **Pecho**: `0.75×` de daño.
  - **Piernas**: `0.45×` de daño y ralentización temporal.
  - **Ejecución con Cuchillo (`[1]`)**: Rematar a un zombie aturdido o cojo otorga `+12 HP`, `+30 Energía`, munición y *hitstop*.

## Arsenal y Desbloqueos

| Tecla | Arma | Desbloqueo | Características |
| :--- | :--- | :--- | :--- |
| `1` | **Cuchillo de combate** | Inicial | Cuerpo a cuerpo, sin munición; **estocada pesada** con clic derecho (`-15` Energía) |
| `2` | **Desert Eagle .50** | Inicial | Semiautomática, alta precisión |
| `3` | **AK-47** | 10 bajas | Automática, cargador de 30 balas |
| `4` | **Escopeta de combate** | 25 bajas | 7 perdigones, *knockback* alto y penetración (2) a quemarropa |
| `5` | **Francotirador AWP** | 35 bajas | Mira telescópica ADS (`24°`) y penetración (hasta 3 zombies) |
| `6` | **Lanzacohetes RPG** | 60 bajas | Proyectil explosivo en área |
| `G` | **Granada** | Inicial (2) | Rebota en muros y detona en área (`+1` por oleada) |

## Enemigos

- **Walker**: Velocidad y resistencia estándar.
- **Runner**: Rápido, menos vida y desplazamiento oscilante (aparece desde las **10 bajas**).
- **Crawler**: Zombie bajo pegado al suelo (requiere apuntar hacia abajo).
- **Spitter**: Escupe proyectiles ácidos a distancia con aviso previo cuando tiene línea de visión directa.
- **Boomer**: Variante ámbar explosiva que detona en área al morir.
- **Zombie Negro (Shadow)**: Aparece a partir de las **50 bajas** (progresivo de 1 hasta 5 activos). Alta velocidad, mucha vida y gran resistencia al retroceso.
- **Mini-Jefe de Sector**: Aparece cada **5 oleadas** (`1.25×` tamaño, gran salud y recompensa garantizada).

## Controles

- **`WASD`**: Moverse (con *wall sliding*)
- **`Shift`**: Correr (consume barra de Energía)
- **`Ratón` / `Flechas`**: Apuntar (horizontal y vertical)
- **`Clic Izquierdo` / `Espacio`**: Disparar / Acuchillar
- **`Clic Derecho`**: Zoom / Apuntar con mira (ADS) · Estocada pesada con Cuchillo (`-15` Energía)
- **`R`**: Recargar (pulsa **`R`** en la zona verde para **Recarga Activa** `+25%` daño)
- **`1`–`6`, `Q`/`E` o `Rueda del ratón`**: Cambiar de arma
- **`B`**: Alternar modo **Auto / Ráfaga ×3** en la AK-47
- **`G`**: Mantener para cocinar granada y soltar para lanzar
- **`T`**: Alternar tipo de granada (**Frag** / **Pulso PEM**)
- **`Tab`**: Mostrar/ocultar minimapa táctico (`46×46`)
- **`F3`**: Mostrar/ocultar telemetría de rendimiento
- **`O`**: Abrir menú de Ajustes y Rendimiento
- **`P`**: Pausa
- **`M`**: Activar/silenciar música
- **`F` / `F11`**: Pantalla completa

## Cómo Ejecutar en Local

Al usar módulos ES6 (`type="module"`), necesita servirse mediante HTTP local:

```bash
cd toroid-zero
python3 -m http.server 8080
```

Luego abre `http://localhost:8080/` en tu navegador.

## Estructura del Proyecto

```text
toroid-zero/
├── index.html          # Estructura principal, HUD, PWA y modales
├── manifest.webmanifest# Manifiesto PWA (instalable en Android / pantalla completa)
├── sw.js               # Service Worker offline para caché de estáticos
├── LICENSE             # Licencia GNU GPLv3
├── README.md           # Documentación del proyecto
├── assets/
│   └── banner.jpg      # Banner principal del repositorio
├── icons/
│   ├── icon.svg        # Icono vectorial de la app
│   ├── icon-192.png    # Icono PWA 192x192 (Android)
│   └── icon-512.png    # Icono PWA 512x512 (Android)
├── css/
│   └── style.css       # Estilos Mobile-First, HUD y controles táctiles
└── src/
    ├── main.js         # Bucle principal, controles, rachas y estado
    ├── map.js          # Mapa toroidal 64x64 y generador
    ├── assets.js       # Texturas y sprites procedurales en Uint32Array
    ├── renderer.js     # Motor 2.5D, LUT de niebla, Floor Casting y Z-buffer
    ├── player.js       # Movimiento, sprint, colisiones y ADS suave
    ├── weapons.js      # Arsenal, hitscan, penetración, granadas y RPG
    ├── enemies.js      # Pool de enemigos, Flow Field BFS, cajas y props
    ├── audio.js        # Efectos espacializados y música dubstep procedural
    ├── touch.js        # Controles táctiles multi-touch para móviles
    └── i18n.js         # Diccionario bilingüe Español / Inglés (ES/EN)
```

## Créditos

- **Creador, desarrollo y diseño**: [Kenny Waddell](https://github.com/KennyWaddell)

## Licencia

Este proyecto está bajo la licencia **GNU General Public License v3.0 (GPLv3)**. Consulta el archivo [LICENSE](LICENSE) para más detalles.
