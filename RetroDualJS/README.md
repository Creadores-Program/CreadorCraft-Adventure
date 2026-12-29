# RetroDual2D Engine

**Motor gráfico y de simulación 2D para CreadorCraft** (personaje principal: **Max**),
desarrollado para **Creadores Program** — <https://github.com/Creadores-Program>.

Versión **Web en JavaScript**, estrictamente compatible con **ECMAScript 3 (ECMA-262, 3.ª edición)**
para funcionar en navegadores y WebViews antiguos desde **2009** (Android 2.x WebView, Symbian, etc.).

- Un solo archivo listo para producción: `dist/retrodual2d.min.js` (incluye todo el motor).
- Código fuente modular en `src/` (16 módulos ES3 puros).
- Suite de tests automatizados con aserciones estilo JUnit: `tests/run-tests.js` (312 aserciones).
- Demo ejecutable sin servidor: `demo/demo.html`.

```html
<script src="retrodual2d.min.js"></script>
<script>
    var engine = new RetroDual2DEngine('game'); /* ID del <div> contenedor */
    engine.start();
</script>
```

---

## Índice

1. [Inicio rápido](#1-inicio-rápido)
2. [Arquitectura del motor](#2-arquitectura-del-motor)
3. [API pública completa](#3-api-pública-completa)
4. [Integración con la capa de red](#4-integración-con-la-capa-de-red)
5. [Guía del atlas de entidades 64×64, manos y sistema de animación](#5-guía-del-atlas-de-entidades-64×64-manos-y-sistema-de-animación)
6. [Compatibilidad ES3 y degradación elegante](#6-compatibilidad-es3-y-degradación-elegante)
7. [Sistemas internos](#7-sistemas-internos)
8. [Suite de tests](#8-suite-de-tests)
9. [Estructura del proyecto](#9-estructura-del-proyecto)

---

## 1. Inicio rápido

El motor se monta dentro de un `<div>` y renderiza **todo el juego en un `<canvas>`**
que ocupa el **100 % del ancho y del alto** del contenedor. Solo los botones táctiles,
textos y paneles del HUD viven fuera del canvas (elementos DOM sobre él).

```html
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>html,body{margin:0;height:100%} #game{position:relative;width:100%;height:100%}</style>
</head>
<body>
<div id="game"></div>
<script src="retrodual2d.min.js"></script>
<script>
var engine = new RetroDual2DEngine('game');

/* La red suele empezar con AssetsDatapacket + LevelDatapacket.
   El motor expone parseServerPacket() para aplicar los bytes del
   protocolo directamente (ver sección 4). */

engine.start();
</script>
</body>
</html>
```

---

## 2. Arquitectura del motor

```
new RetroDual2DEngine(containerId)
        │
        ├── world        RD2D.World            mundo 2D wrap-X (index = y + x*maxY)
        ├── textures     RD2D.TextureStore     texturas + color primario + caché ±1 pantalla (TTL 60 s)
        ├── audio        RD2D.AudioSystem      audio 3D posicional con degradación
        ├── collision    RD2D.CollisionSystem  colisiones RGBA (entidades y bloques)
        ├── physics      RD2D.Physics          gravedad/salto/vuelo del jugador local
        ├── camera       RD2D.Camera           cámara continua con wrap-X
        ├── player       RD2D.Player           jugador local (vida, rubíes, inventario 25)
        ├── entities[]   RD2D.Entity           entidades y jugadores remotos
        ├── input        RD2D.InputSystem      teclado + touch + mouse + gamepad
        ├── interact     RD2D.InteractSystem   interacción rango 4 + raycast de oclusión
        ├── hud          RD2D.Hud              HUD DOM (vida, rubíes, chat, hotbar, inventario)
        ├── ui           RD2D.UIFrame          UI modulares del protocolo
        └── renderer     RD2D.Renderer         render canvas 2D con triple dibujado wrap-X
```

El bucle principal corre a **20 ticks/s** (50 ms, como Minecraft) para la simulación y
`requestAnimationFrame` (con fallback a `setTimeout`) para el render.

---

## 3. API pública completa

Todos los métodos devuelven `this` (encadenable) salvo que se indique otra cosa.
Los nombres están alineados 1:1 con los DataPackets del protocolo CreadorCraft 2D
(`https://github.com/Creadores-Program/CreadorCraft-Adventure-Protocol-Doc`).

### 3.1 Ciclo de vida

| Método | Descripción |
| --- | --- |
| `new RetroDual2DEngine(containerId)` | Crea el motor y monta el canvas en el `<div>` indicado. |
| `start()` | Arranca el bucle de tick + render. |
| `stop()` | Detiene el bucle. |

### 3.2 Mundo y bloques

| Método | DataPacket | Descripción |
| --- | --- | --- |
| `setLevel(maxX, blocks)` | `LevelDatapacket 0x05` | Dimensiona el mundo (`maxX` × `maxY=100`) y carga la matriz de bloques (`index = y + x*maxY`, `length = maxX*maxY`). |
| `updateBlock(index, id)` | `BlockUpdate 0x16` | Actualiza un bloque por índice. |
| `bulkBlockUpdate(indices[], ids[])` | `BulkBlockUpdate 0x15` | Actualización masiva por índices e IDs. |
| `setLiquidBlocks(ids)` | `SetLiquidBlocks 0x0B` | Define los bloques líquidos (sin colisión). |
| `setVoidBlocks(ids)` | `SetVoidBlocks 0x0C` | Define los bloques void (sin colisión). |
| `getBlock(x, y)` | — | Devuelve el ID del bloque en `(x, y)` (con wrap en X). |

### 3.3 Assets, texturas y caché

| Método | Descripción |
| --- | --- |
| `setAssetsBaseUrl(url)` | URL base para construir las URLs de assets (`https://url/b/id.png`, `/e`, `/i`, `/a`, `/f`, `sun.png`, `moon.png`, `daycloud.png`, …). |
| `registerAsset(id, version, type)` | Registra un asset del manifiesto (versiones distintas provocan recarga). |
| `setAssetsManifest(baseUrl, assets[])` | Aplica el `AssetsDatapacket` completo. |
| `preloadAround()` | Recalcula la caché por proximidad: mantiene HOT las texturas de los bloques en un radio de **±1 pantalla** del jugador y purga las que salen con un **TTL de 60 s**. Se llama automáticamente cada 10 ticks. |

`type` usa las constantes `RD2D.config.ASSET_TYPE`:
`BLOCK=0x01, ENTITY=0x02, AUDIO=0x03, ITEM=0x04, SUN=0x05, MOON=0x06, CLICK_SOUND=0x07,
DAY_CLOUD=0x08, NIGHT_CLOUD=0x09, RAIN_CLOUD=0x10, BACKGROUND=0x11, RUBY=0x12`.

**Color primario**: al procesar cada textura el motor extrae su color dominante
(histograma ponderado por alfa). Si el servidor actualiza un bloque cuya textura
aún no cargó, el renderer lo pinta inmediatamente con su color primario (o gris
si aún no se conoce) y lo reemplaza por la textura real al completarse la descarga.

### 3.4 Jugador local

| Método | DataPacket | Descripción |
| --- | --- | --- |
| `setPlayerEntity(assetId)` | `SetPlayerEntity 0x0E` | Skin del jugador (asset tipo entidad, atlas 64×64). |
| `setSpawn(x, y)` | `SetSpawn 0x10` | Posición de aparición (coordenadas en bloques). |
| `setHealth(v)` | `SetHealth 0x1A` | Vida: `-1` inmortal, `0..100`. |
| `setRubies(n)` | `SetRubies 0x12` | Cantidad de rubíes del HUD. |
| `setXP(level, pct)` | `SetXP 0x13` | Nivel y porcentaje de experiencia. |
| `setInventory(items[25])` | `SetInventory 0x0D` | Los 25 slots del inventario. |
| `setItemByIndex(idx, id)` | `SetItemByIndex 0x17` | Reemplaza un slot por índice. |
| `setItemHand(idx)` / `selectHandItem(idx)` | `SetItemHand 0x16` | Índice del ítem en mano (0–24). `selectHandItem` además emite `requestSetItemHand` para la red. |
| `setSpeed(v)` | `SetSpeed 0x19` | Velocidad en bloques/tick (por defecto `0.20`). |
| `setGravity(on)` | `SetGravity 0x1B` | Predicción de gravedad (`false` = vuelo). |
| `moveSelf(x, y)` | `Move 0x1E` | Teletransporte/posición autoritativa del jugador (ID mundial 0). Repone la animación (sin caminar). |

### 3.5 Entidades y jugadores remotos

| Método | DataPacket | Descripción |
| --- | --- | --- |
| `spawnEntity(assetId, worldId, x, y, name)` | `SpawnEntity 0x0F` | Añade una entidad (posiciones escaladas ×100 se leen con el lector del protocolo). |
| `moveEntity(worldId, x, y)` | `Move 0x1E` | Mueve una entidad por ID mundial con **animación automática**: caminar si el desplazamiento es corto, salto si sube más de 0.5 bloques sobre su línea base de suelo, y teleport (sin animación) si el destino está muy lejos. |
| `removeEntity(worldId)` | `RemoveEntity 0x14` | Elimina una entidad por ID mundial. |

### 3.6 Ambiente

| Método | DataPacket | Descripción |
| --- | --- | --- |
| `setAmbient(on)` | `SetAmbient 0x06` | Activa el ciclo día/noche y el clima; si es `false` se usa fondo estático. |
| `setBackgroundColor(r, g, b)` | `SetBackgroundColor 0x07` | Color de fondo si el ambiente está apagado. |
| `setBackgroundAsset(id)` | `SetBackgroundAsset 0x08` | Asset de fondo si el ambiente está apagado. |
| `setTime(ticks)` | `SetTime 0x09` | Hora del mundo en ticks (0–24000). |
| `setWeather(id)` | `SetWeather 0x0A` | `1` despejado, `2` lluvia, `3` nieve. |

### 3.7 Audio

| Método | DataPacket | Descripción |
| --- | --- | --- |
| `playSound(id)` | `PlaySound 0x20` | Reproduce un asset de audio sin posición. |
| `playSoundAt(id, x, y, loop)` | `PlaySound 0x20` | Reproduce con **audio 3D posicional**: atenuación por distancia y paneo según la posición relativa al jugador, usando la **distancia X mínima por wrap-around**. |
| `stopSound(id)` | `StopSound 0x21` | Detiene el audio por ID de asset. |

Cadena de degradación: `PannerNode` → `StereoPannerNode` → `GainNode` (Web Audio) →
`<audio>` con volumen → silencio seguro. El contexto se desbloquea con el primer gesto.

### 3.8 HUD, chat, pausa e inventario

| Método | Descripción |
| --- | --- |
| `addChatMessage(text)` | Añade una línea al chat en pantalla (`ChatDatapacket 0x1D` del servidor). |
| `sendChat(text)` | Emite `chatSend` para que la red lo envíe y lo muestra localmente. |
| `toggleChat()` / `togglePause()` / `toggleInventory()` | Alternan los paneles. |
| `setPaused(on)` | Pausa la simulación y el render; emite `pauseChanged` (→ `SetPauseDatapacket 0x1C`). |
| `showUI(ui, cb)` | Muestra una UI del protocolo (`ModalUI`, `SimpleUI`, `CustomUI`); `cb` recibe la respuesta. |

**HUD por defecto** (todo DOM, fuera del canvas):
- Arriba a la izquierda: **vida** (corazones, `∞` si inmortal), **rubíes** (con el asset `ruby.png`) y XP.
- Arriba al centro: botones **Chat** y **Pausa**.
- Abajo al centro: **hotbar minimalista de 1 slot** (ítem en mano) + botón **Inventario**.
- Panel de inventario: **25 slots**, el slot equipado queda resaltado; tocar un slot lo equipa en la mano.

### 3.9 Eventos (`engine.on(nombre, fn)`)

| Evento | Momento |
| --- | --- |
| `tick(n)` | Cada tick de simulación (20/s). |
| `selfMove(x, y)` | El jugador local se movió (→ enviar `MoveDatapacket`). |
| `interact(ev)` | Interacción del jugador: `{clickType, targetType, x, y, entityWorldId, inRange, occluded, allowed}` (→ `InteractDatapacket 0x18`). |
| `chatSend(text)` | El jugador envió un chat (→ `ChatDatapacket 0x1D`). |
| `requestSetItemHand(idx)` | El jugador cambió el ítem en mano (→ `SetItemHandDatapacket 0x16`). |
| `pauseChanged(on)` | Entró/salió de pausa (→ `SetPauseDatapacket 0x1C`). |
| `uiResponseReady(writer)` | Respuesta de UI serializada lista para enviar. |
| `disconnected(reason)` | El servidor envió `DisconnectDatapacket`. |
| `packet(pk)` | Cada paquete aplicado (útil para logging). |
| `textureLoaded(key, tex)` | Una textura terminó de cargar. |
| `levelLoaded(maxX)` / `spawned(x,y)` / `blockUpdated(i,id)` / `entitySpawned(e)` / `entityRemoved(id)` / `healthChanged(v)` / `rubiesChanged(n)` | Notificaciones de estado. |

---

## 4. Integración con la capa de red

El motor **no abre sockets**: expone las herramientas para conectar cualquier
transporte (WebSocket/WSS) con el mínimo código posible. El protocolo es binario
Big-Endian; el flujo recomendado:

```js
var engine = new RetroDual2DEngine('game');
var ws = new WebSocket('wss://mi-servidor.creadorcraft.com');
ws.binaryType = 'arraybuffer';

/* ---- Servidor -> Cliente: aplicar cualquier DataPacket en 1 línea ---- */
ws.onmessage = function (e) {
    var bytes = e.data;                   /* ArrayBuffer o array de bytes */
    engine.parseServerPacket(bytes);      /* aplica Assets/Level/Spawn/Chat/... */
};

/* ---- Cliente -> Servidor: helpers de encode (BinaryWriter) ---- */
ws.onopen = function () {
    ws.send(engine.encodeLogin(ticket6bytes).toArrayBuffer()); /* 0x01 */
    /* ... tras cargar recursos: */
    ws.send(engine.encodeDone().toArrayBuffer());              /* 0x11 */
};
setInterval(function () { ws.send(engine.encodePing().toArrayBuffer()); }, 15000);

engine.on('selfMove', function (x, y) {
    ws.send(engine.encodeMove(0, x, y).toArrayBuffer());       /* 0x1E, ID 0 = jugador local */
});
engine.on('interact', function (ev) {
    if (!ev.allowed) { return; }  /* oclusión o fuera de rango: el motor ya lo filtró */
    ws.send(engine.encodeInteract(ev.clickType, ev.x, ev.y, ev.entityWorldId || 0).toArrayBuffer());
});
engine.on('chatSend', function (t) { ws.send(engine.encodeChat(t).toArrayBuffer()); });
engine.on('requestSetItemHand', function (i) { ws.send(engine.encodeSetItemHand(i).toArrayBuffer()); });
engine.on('pauseChanged', function (on) { ws.send(engine.encodeSetPause(on).toArrayBuffer()); });
engine.on('uiResponseReady', function (writer) { ws.send(writer.toArrayBuffer()); });

engine.start();
```

### Detalles de mapeo con la especificación

- **Coordenadas escaladas**: `SpawnEntityDatapacket`, `SetSpawnDatapacket` y
  `MoveDatapacket` viajan como `pos * 100` en `unsigned short`. El
  `BinaryReader.coord()` del motor ya divide entre 100 y el `BinaryWriter.coord()`
  multiplica y clampea. `parseServerPacket` lo aplica automáticamente.
- **Indexado de bloques**: `index = y + (x * maxY)` con `maxY = 100` fijo y
  `maxX` entre 50 y 500; `parseServerPacket` del `LevelDatapacket` lee
  `maxX` y luego `maxX * 100` unsigned shorts.
- **ID mundial 0** = jugador local (convención del protocolo).
- **Plataforma Web** = `0x12` en `LoginDatapacket` (el motor la usa en `encodeLogin`).
- **Formato de assets**: `https://urlBase/b/{id}.png` (bloques), `/e` (entidades),
  `/i` (ítems), `/a/{id}.ogg` (audio; en J2ME el servidor sirve `.wav`),
  `/f` (fondos) y `sun.png`, `moon.png`, `click.ogg`, `daycloud.png`,
  `nightcloud.png`, `raincloud.png`, `ruby.png`. `RD2D.config.assetUrl()`
  construye cada URL.
- **Nota sobre opcodes compartidos**: la especificación usa `0x16` tanto para
  `BlockUpdate` como para `SetItemHand` y `0x1C` para `SetPause`. El despachador
  de `parseServerPacket` resuelve `0x16` como `BlockUpdate` (contexto S→C);
  para `SetItemHand` entrante usa el mismo método `setItemHand()`.
- **Tiempos**: ping cada 15 s, timeout a 120 s, desconexión por pausa > 5 min —
  esa lógica pertenece a la capa de red; el motor solo expone `setPaused`.

---

## 5. Guía del atlas de entidades 64×64, manos y sistema de animación

Las **entidades y jugadores** (incluido Max) usan un formato distinto al resto de
los assets: un atlas de **64×64 px** dividido en **4 cuadrantes de 32×32 px**.

### 5.1 Cuadrantes del atlas

```
       0          32          64
     0 ┌───────────┬───────────┐
       │ Q1 NORMAL │ Q2 CAMINAR│
       │ mano      │ mano      │
       │ (23,20)   │ (25,20)   │
    32 ├───────────┼───────────┤
       │ Q3 SALTO  │ Q4 SALTO  │
       │           │ CAMINANDO │
       │ mano      │ mano      │
       │ (22,18)   │ (24,18)   │
    64 └───────────┴───────────┘
```

| Cuadrante | Posición | Estado | Mano `(x, y)` | Descripción de la pose |
| --- | --- | --- | --- | --- |
| **Q1** | arriba izquierda `(0, 0)` | Normal / reposo | **(23, 20)** | Personaje de pie, mano relajada a la altura de la cadera. En reposo el motor añade la animación de **respiración** (ver 5.3). |
| **Q2** | arriba derecha `(32, 0)` | **Caminar** | **(25, 20)** | Piernas en zancada; la mano va **poco más adelante** que en Q1 (+2 px) para simular que mueve la mano. |
| **Q3** | abajo izquierda `(0, 32)` | Salto (estilo Mario) | **(22, 18)** | En el aire sin avance horizontal: piernas recogidas, mano levemente atrás (equilibrio). |
| **Q4** | abajo derecha `(32, 32)` | Salto caminando | **(24, 18)** | Zancada recogida en el aire: pierna delantera adelantada y trasera retrasada; mano adelantada 2 px respecto a Q3. |

### 5.2 Selección de cuadrante (`Entity.quad(now)`)

El motor elige el cuadrante según el **estado de movimiento** de la entidad:

| Situación | Cuadrante(s) usados |
| --- | --- |
| Quieto en el suelo | **Q1** + respiración |
| Caminando en el suelo | Ciclo **Q2 ↔ Q1** a 8 fps (2 frames) |
| Interactuando en el suelo | Ciclo **Q2 ↔ Q1** + ítem **rotando** |
| En el aire sin avanzar | **Q3** |
| En el aire avanzando | **Q4** |
| Interactuando en el aire | **Q3/Q4** (según avance) + ítem **rotando** |

- Jugador local: el estado sale de la física y del input (`A`/`D` = avanzar,
  `W` = saltar). En vuelo (sin gravedad) se usan las poses de suelo.
- Entidades remotas: el estado se **infiere automáticamente** de cada
  `MoveDatapacket` (ver 5.4).

### 5.3 Animaciones del propio sprite

| Animación | Comportamiento | Constantes (`RD2D.config.ENGINE`) |
| --- | --- | --- |
| **Caminar** | Alterna Q2 (paso) y Q1 (normal) cada 125 ms; la mano —y el ítem con ella— se adelanta 2 px en el frame de paso, simulando el balanceo del brazo. | `WALK_FRAME_MS: 125` |
| **Respiración** | Solo en reposo: el sprite **baja muy poco** (0..2 px) y vuelve a su posición normal, en un ciclo suave de 2.4 s. No se aplica al caminar, saltar o interactuar. | `BREATHE_PERIOD_MS: 2400`, `BREATHE_AMPLITUDE_PX: 2` |
| **Ítem rotando** | Mientras dura la interacción (`playUse`, ~350 ms) el ítem de la mano **gira** alrededor de la mano a 1 vuelta/s; el giro se espeja al mirar a la izquierda. El cuerpo usa la pose "como si caminara". | `ITEM_ROT_SPEED: 2π rad/s` |

Métodos relacionados (todos deterministas con el parámetro `now`, útil para tests):

```js
entity.quad(now);            /* 0..3: cuadrante activo en ese instante */
entity.breatheOffset(now);    /* 0..-2 px: bajada de respiración (solo reposo) */
entity.itemAngle(now);        /* radianes de rotación del ítem (0 si no usa) */
entity.playUse(now, ms);      /* activa la animación de uso */
```

### 5.4 Auto-animación de entidades remotas (MoveDatapacket)

Con cada `moveEntity(worldId, x, y)` el motor calcula la animación automáticamente
(`Entity.autoAnim`), sin que el servidor envíe nada extra:

| Movimiento recibido | Animación resultante |
| --- | --- |
| Desplazamiento corto (≤ 16 bloques) | **Camina** en la dirección del movimiento; la mirada usa el **camino más corto con wrap** (correcto al cruzar el borde del mundo). |
| Sube **más de 0.5 bloques** sobre su línea base de suelo | Sprite de **salto** (Q3, o Q4 si además avanza). Subir 0.5 o menos no se considera salto. |
| Desplazamiento a una **parte del mundo muy lejos** (> 16 bloques) | **Teleport**: sin animación de caminar ni saltar, snap directo al destino y nueva línea base de suelo (respiración en reposo). |

Casos especiales que el motor resuelve solo:

- **Dejan de llegar Moves** → a los 300 ms la entidad deja de caminar
  (`MOVE_TIMEOUT_MS`).
- **Queda "en el aire" sin cambiar de Y** durante 450 ms (`AIR_STABLE_MS`) →
  aterrizó en un nivel superior: la línea base de suelo se re-basa a su Y actual.
- **Cae por debajo de la línea base** → sigue considerándose en suelo y la línea
  base baja con ella (volver a subir > 0.5 bloques reactiva el salto).

### 5.5 Espejo al mirar al lado contrario

Por defecto los cuadrantes se dibujan mirando a la **derecha**. Al mirar a la
**izquierda** el cuadrante se espeja horizontalmente:

```
x' = 32 − x − w_mano        (la coordenada y se conserva)
```

- El motor lo implementa con `ctx.translate(x + tamaño); ctx.scale(-1, 1)`.
- El ítem en mano se ancla a la coordenada de mano del cuadrante activo y se
  espeja con la misma transformación, de modo que la espada/poción siempre
  "sale" de la mano correcta. Al rotar (interacción) el giro también se espeja.
- Las constantes están expuestas en `RD2D.HAND_POINTS`
  (`REST`, `WALK`, `JUMP`, `JUMP_WALK`) y los cuadrantes se eligen con
  `Entity.quad()`: `0` normal, `1` caminar, `2` salto, `3` salto caminando.

**Recomendación para los artistas**: dibujar el cuerpo centrado en `x ∈ [10, 22]`
con la cabeza en `y ∈ [4, 14]`, dibujar en **Q2 la zancada con la mano adelantada
2 px** respecto a Q1, y exportar sin relleno en las zonas
transparentes (el motor recorta la caja de colisión según los píxeles visibles).

---

## 6. Compatibilidad ES3 y degradación elegante

**Prohibido en todo el código** (y verificado automáticamente en el build):
`let`, `const`, arrow functions, `class`, template literals, destructuring,
`for..of`, `Promise`, `fetch`, `Symbol`, `async/await`.

El motor usa exclusivamente `var`, `function`, herencia por prototipos y bucles
`for` clásicos, con fallbacks para:

| API moderna | Fallback ES3 |
| --- | --- |
| `requestAnimationFrame` | cadena completa `webkit/moz/o/ms` → `setTimeout(fn, 16)` |
| `cancelAnimationFrame` | incluye `*CancelRequestAnimationFrame` prefijados → `clearTimeout` |
| `Date.now()` | `new Date().getTime()` |
| `Array.prototype.forEach/indexOf/map` | polyfills incluidos (el motor internamente usa bucles `for`) |
| `addEventListener` | `attachEvent` (IE antiguo) → asignación `on+type` como último recurso |
| `Uint8Array` / `ArrayBuffer` | arrays planos de bytes |
| `AudioContext` | cadena `webkit/moz/o/msAudioContext` → degradación a `<audio>` o silencio |
| `PannerNode`/`StereoPannerNode` | cadena de degradación hasta `<audio>` o silencio |
| `ctx.imageSmoothingEnabled` | fijado vía todos los prefijos (`webkit/moz/ms/oImageSmoothingEnabled`); ignorado en silencio si no existen |
| `canvas.getContext('2d')` | reintenta con la variante no estándar `experimental-2d` de motores WebKit/Opera antiguos |
| `style.transform` | `RD2D.cssTransform` detecta `transform`/`webkitTransform`/`MozTransform`/`msTransform`/`OTransform`; `RD2D.applyGpuHint(el)` aplica `translateZ(0)` para aceleración por GPU |
| `TextEncoder/TextDecoder` | codificador/decodificador UTF-8 propio en ES3 |
| Canvas 2D | mensaje de degradación (los navegadores de 2009 con canvas sí lo tienen) |

> Ayudantes públicos de compatibilidad: `RD2D.get2D(canvas)`,
> `RD2D.setImageSmoothing(ctx, bool)`, `RD2D.cssTransform`, `RD2D.applyGpuHint(el)`,
> `RD2D.onEvent/offEvent` y `RD2D.rAF/cAF` — todos disponibles para el juego anfitrión.

El build valida la sintaxis con **acorn en modo `ecmaVersion: 3`** (`build/check-es3.js`)
y el minificador está configurado con `arrows:false` para no introducir sintaxis moderna.

---

## 7. Sistemas internos

### 7.1 Mundo cíclico en X (wrap-around)

- `World.wrapX(x)` normaliza con `((x % maxX) + maxX) % maxX`: pasar de la última
  coordenada conecta con la `0` y viceversa.
- La cámara mantiene una **posición interna continua** (sin normalizar) y sigue al
  jugador por el **camino más corto** (`deltaWrapX`), por lo que no hay saltos ni
  cortes visuales al cruzar el borde.
- El renderer dibuja la ventana visible **hasta 3 veces** (copias en `±maxX`) para
  que el borde se vea continuo; colisiones, audio, raycast y distancia usan la
  misma métrica de wrap.
- En **Y no hay ciclo**: límites superior `0` e inferior `maxY`, con clamp de cámara,
  física y bloques.

### 7.2 Colisiones por RGBA

- **Entidades**: al cargar el atlas se analizan los píxeles visibles (alfa ≥ 16) del
  cuadrante; la caja de colisión se **recorta** al bounding-box visible
  (`EntityHitbox.ox/oy/w/h` como fracciones del cuadrante) y cada esquina se
  recorta hasta 8 px según la distribución de color visible (esquinas "redondeadas").
- **Bloques sólidos**: se evalúa la **primera hilera superior** de píxeles visibles;
  si **todos** tienen alfa ≥ **200**, esa fila define el borde superior sólido
  (evita micro-saltos al caminar sobre pasto). El resultado queda en
  `Texture.topRowSolid`.
- **Exclusiones garantizadas**: bloques void, líquidos no sólidos, sol, nubes y
  **entidades entre sí** jamás generan colisión.

### 7.3 Caché de texturas por proximidad

- Estados por textura: `HOT` (en el radio de ±1 pantalla del jugador),
  `COOLING` (salió del radio, TTL de 60 s) y `EXPIRED` (se liberó la imagen).
- Re-entrar al radio dentro del TTL **reutiliza** la textura sin descargar
  (`stats.cacheHits`); tras expirar se re-descarga (`stats.downloads`).
- Las texturas de entidades visibles, del jugador, de los ítems del inventario y
  las ambientales (sol/luna/nubes/rubí/fondo) también se mantienen HOT.

### 7.4 Audio 3D posicional

- `AudioSystem.computeSpatial(oyenteX, oyenteY, x, y, maxX)` calcula
  `{dist, gain, pan, audible}` usando la **distancia X mínima por wrap**.
- Ganancia `1/(1 + dist·0.25)` con umbral de silencio; paneo `clamp(dx/16, −1, 1)`;
  alcance máximo 48 bloques (~3 pantallas).
- En Web Audio se usa `PannerNode` (equalpower, posición relativa `(dx, −dy, 0)`)
  y si no existe, `StereoPannerNode`, y si no, solo ganancia.

### 7.5 Interacción con línea de visión

- Rango máximo: **4 bloques** (centro del jugador al centro del bloque; para
  entidades, al punto más cercano de su caja).
- **Raycast de oclusión** con muestreo cada 0.25 bloques (respetando wrap):
  cualquier bloque sólido interpuesto bloquea la interacción **tanto con bloques
  como con entidades**. La celda del propio objetivo no se auto-ocluye.
- Entradas: clic corto/prolongado (mouse), touch corto/largo, botón gamepad
  **A** (corto) o **B** (prolongado). El evento `interact` incluye
  `inRange`, `occluded` y `allowed` para que la red decida.

### 7.6 Controles por dispositivo

| Dispositivo | Controles |
| --- | --- |
| **PC** | `A`/`D` o flechas ←/→ mover, `W`/↑ saltar, `S`/↓ bajar (vuelo), clic corto/izquierdo y prolongado/derecho interactuar, `E` inventario, `T` chat, `Esc` pausa. |
| **Móvil / Tablet** | Botones táctiles en pantalla: **◀ Atrás**, **▶ Avanzar**, **⤒ Salto**; touch corto / touch largo para interactuar. |
| **Consola / Gamepad** | Stick izquierdo/D-pad mover, **A** interact corto, **B** interact prolongado, **X** inventario, **Y** chat, **Start** pausa. |

La detección es automática (`InputSystem.detectDevice()`: gamepad conectado →
móvil táctil → PC) y los botones táctiles solo aparecen en dispositivos táctiles.

---

## 8. Suite de tests

```bash
node tests/run-tests.js
```

Salida estilo JUnit: cada test imprime `-> Nombre` y las aserciones fallidas
muestran `esperado`/`obtenido`. Al final: `RESULTADO: 312/312 aserciones OK, 0 fallos — TODOS LOS TESTS PASARON`.

Cobertura (14 grupos, 312 aserciones):

1. **Wrap-around del mundo en X y límites en Y** — índice del protocolo, wrap atrás/adelante, límites Y.
2. **Caché de texturas** — color primario, pintado con color primario antes de cargar, radio ±1 pantalla, reutilización dentro del TTL, expiración a los 60 s.
3. **Colisiones RGBA** — sólidos vs void/líquido, wrap-X en colisión, entidades no colisionan entre sí, hitbox recortada por píxeles visibles, fila superior alfa ≥ 200, esquinas redondeadas.
4. **Interacción** — rango 4 bloques (con wrap), oclusión de bloques y entidades por raycast, bloque vecino sin auto-oclusión, `execute` emite el evento del protocolo.
5. **Audio posicional** — distancia mínima por wrap, paneo, atenuación, rango audible.
6. **HUD e inventario** — corazones/inmortalidad, rubíes dinámicos, 25 slots, cambio de ítem en mano con evento de red, SetItemByIndex, chat, pausa.
7. **Protocolo binario** — Big-Endian, UTF-8 multibyte, encode de Login/Ping/Done/Chat/Move/Interact/SetItemHand/SetPause, parse de los 25+ DataPackets del servidor.
8. **Física y cámara** — gravedad, salto Mario, movimiento continuo con wrap, vuelo, cámara sin saltos y con clamp Y.
9. **Atlas de entidades** — cuadrantes normal/caminar/salto/salto-caminar, ciclo de caminar de 2 frames, coordenadas de mano (mano de caminar +2 px adelante).
10. **Animación** — respiración (0..2 px, solo reposo), ítem rotando (2π rad/s), auto-animación de entidades remotas (caminar, mirada con wrap en el borde, salto > 0.5 bloques, teleport lejano sin animación, re-basado al aterrizar más arriba), `moveSelf` sin animación.
11. **UI del protocolo** — ModalUI con respuesta serializada a bytes, parse de UIDatapacket.
12. **Polyfills ES3** — rAF, Date.now, `util.mod` con negativos, experimental-2d, prefijos vendor (transform/smoothing), addEvent con fallback `on+type`, AudioContext prefijado.
13. **Render** — frame completo (cielo, sol, nubes, lluvia, bloques con textura y con color primario).
14. **Bucle integrado** — ticks, aterrizaje, avance del tiempo, emisión de selfMove.

En navegador: abrir `tests/test-browser.html` (usa la misma suite y canvas real).

---

## 9. Estructura del proyecto

```
retrodual2d/
├── src/                    Código fuente ES3 (16 módulos)
│   ├── 00-header.js          Encabezado y mapa de la arquitectura
│   ├── 00-polyfills.js       Compatibilidad ES3 (rAF, Date.now, eventos)
│   ├── 01-utils.js           Wrap-X, AABB, clamp, escape, detección táctil
│   ├── 02-binary.js          BinaryReader/Writer Big-Endian + UTF-8 ES3
│   ├── 03-config.js          OpCodes, AssetType, plataformas, clima, animación
│   ├── 03-types.js           Point, Size, Rect, Color, AssetDef
│   ├── 04-eventemitter.js    EventEmitter por prototipos
│   ├── 05-textures.js        Color primario + caché ±1 pantalla con TTL 60 s
│   ├── 06-audio.js           Audio 3D posicional con degradación
│   ├── 07-world.js           Mundo wrap-X, indexado del protocolo, raycast
│   ├── 08-collision.js       Colisiones RGBA (entidades + fila superior bloques)
│   ├── 09-physics.js         Gravedad, salto Mario, vuelo
│   ├── 10-camera.js          Cámara continua con wrap-X y clamp Y
│   ├── 11-entities.js        Entity/Player: atlas 64×64, ciclo caminar,
│   │                         respiración, ítem rotando, auto-animación (tp)
│   ├── 12-input.js           Teclado + touch + mouse + gamepad
│   ├── 13-renderer.js        Canvas 2D, triple render wrap-X, clima, cielo
│   ├── 14-hud.js             HUD DOM: vida, rubíes, hotbar 1 slot, inventario 25
│   ├── 15-interact.js        Rango 4 bloques + raycast de oclusión
│   ├── 16-uiframe.js         ModalUI / SimpleUI / CustomUI del protocolo
│   └── 17-engine.js          Núcleo + API pública + parse/encode de paquetes
├── dist/                   GENERADO por el build (no se versiona; el CI lo
│   ├── retrodual2d.js        sube como artefacto) — fuente concatenado
│   └── retrodual2d.min.js    archivo único minificado para producción (ES3)
├── build/
│   ├── build.sh              Concatena + valida ES3 (acorn) + minifica
│   └── check-es3.js          Validador de sintaxis ES3 (tokens + parse)
├── tests/
│   ├── assert.js             Aserciones estilo JUnit (assertEqual, assertTrue…)
│   ├── dom-stub.js           DOM/canvas/Image stub para Node
│   ├── run-tests.js          Suite completa (312 aserciones, 14 grupos)
│   └── test-browser.html     La misma suite corriendo en navegador real
├── demo/
│   └── demo.html             Demo jugable sin servidor (NPCs con auto-animación)
├── README.md
└── LICENSE
```

### Build

```bash
./build/build.sh
```

1. Concatena los módulos en `dist/retrodual2d.js`.
2. Valida la sintaxis **ES3 estricta** con acorn (`ecmaVersion: 3`) y un escáner
   de tokens prohibidos.
3. Minifica a `dist/retrodual2d.min.js` (sin arrow functions) y revalida.

---

© 2026 **Creadores Program** — <https://github.com/Creadores-Program>
Motor **RetroDual2D** para **CreadorCraft**. Licencia MIT (ver `LICENSE`).
