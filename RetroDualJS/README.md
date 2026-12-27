# RetroDual2D Engine

**Motor gráfico y de simulación 2D para CreadorCraft** (personaje principal: **Max**),
desarrollado para **Creadores Program Entertainment** — <https://github.com/Creadores-Program>.

Versión **Web en JavaScript**, estrictamente compatible con **ECMAScript 3 (ECMA-262, 3.ª edición)**
para funcionar en navegadores y WebViews antiguos desde **2009** (Android 2.x WebView, Symbian, etc.).

- Un solo archivo listo para producción: `dist/retrodual2d.min.js` (incluye todo el motor).
- Código fuente modular en `src/` (16 módulos ES3 puros).
- Suite de tests automatizados con aserciones estilo JUnit: `tests/run-tests.js` (245 aserciones).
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
5. [Guía del atlas de entidades 64×64 y coordenadas de las manos](#5-guía-del-atlas-de-entidades-64×64-y-coordenadas-de-las-manos)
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
| `moveSelf(x, y)` | `Move 0x1E` | Teletransporte/posición autoritativa del jugador (ID mundial 0). |

### 3.5 Entidades y jugadores remotos

| Método | DataPacket | Descripción |
| --- | --- | --- |
| `spawnEntity(assetId, worldId, x, y, name)` | `SpawnEntity 0x0F` | Añade una entidad (posiciones escaladas ×100 se leen con el lector del protocolo). |
| `moveEntity(worldId, x, y)` | `Move 0x1E` | Mueve una entidad por ID mundial. |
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

## 5. Guía del atlas de entidades 64×64 y coordenadas de las manos

Las **entidades y jugadores** (incluido Max) usan un formato distinto al resto de
los assets: un atlas de **64×64 px** dividido en **4 cuadrantes de 32×32 px**.

```
 (0,0)─────────────32────────────(64,0)
   │  Q1 REPOSO      │  Q2 USO      │
   │  mano (23,20)   │  mano (26,14)│
   │─────────────────┼──────────────│
   │  Q3 SALTO       │  Q4 SALTO+USO│
   │  mano (22,18)   │  mano (25,15)│
 (0,64)───────────────────────────(64,64)
```

### Coordenadas aproximadas de la mano dentro de cada cuadrante (32×32 px)

| Cuadrante | Posición | Estado | Mano `(x, y)` | Descripción de la pose |
| --- | --- | --- | --- | --- |
| **Q1** | arriba izquierda `(0, 0)` | Personaje normal/reposo | **(23, 20)** | Mano relajada a la altura de la cadera, ligeramente al frente; sostiene el ítem del hotbar **sin usarlo** (apunta hacia abajo/atrás). |
| **Q2** | arriba derecha `(32, 0)` | Uso del ítem (`interact`) | **(26, 14)** | Mano **alzada desde el pecho hacia el frente**: el brazo se levanta unos 6 px por encima de la posición de reposo y avanza 3 px hacia adelante. |
| **Q3** | abajo izquierda `(0, 32)` | Salto estilo Mario | **(22, 18)** | En el aire, la mano retrocede 1 px y sube 2 px respecto a Q1 (pose de equilibrio); ítem sin usar. |
| **Q4** | abajo derecha `(32, 32)` | Salto usando el ítem | **(25, 15)** | Mano **frente al pecho, un poco hacia arriba**: adelantada 3 px y elevada 3 px respecto a Q3. |

### Espejo al mirar al lado contrario

Por defecto los cuadrantes se dibujan mirando a la **derecha**. Al mirar a la
**izquierda** el cuadrante se espeja horizontalmente:

```
x' = 32 − x − w_mano        (la coordenada y se conserva)
```

- El motor lo implementa con `ctx.translate(x + tamaño); ctx.scale(-1, 1)`.
- El ítem en mano se ancla a la coordenada de mano del cuadrante activo y se
  espeja con la misma transformación, de modo que la espada/poción siempre
  "sale" de la mano correcta.
- Las constantes están expuestas en `RD2D.HAND_POINTS`
  (`REST`, `USE`, `JREST`, `JUSE`) y los cuadrantes se eligen con
  `Entity.quad()`: `0` reposo, `1` uso, `2` salto, `3` salto+uso.

**Recomendación para los artistas**: dibujar el cuerpo centrado en `x ∈ [10, 22]`
con la cabeza en `y ∈ [4, 14]`, dejar libre la franja derecha del cuadrante
(`x > 28`) para el ítem en mano en Q2/Q4, y exportar sin relleno en las zonas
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
muestran `esperado`/`obtenido`. Al final: `RESULTADO: 245/245 aserciones OK, 0 fallos — TODOS LOS TESTS PASARON`.

Cobertura (13 grupos, 245 aserciones):

1. **Wrap-around del mundo en X y límites en Y** — índice del protocolo, wrap atrás/adelante, límites Y.
2. **Caché de texturas** — color primario, pintado con color primario antes de cargar, radio ±1 pantalla, reutilización dentro del TTL, expiración a los 60 s.
3. **Colisiones RGBA** — sólidos vs void/líquido, wrap-X en colisión, entidades no colisionan entre sí, hitbox recortada por píxeles visibles, fila superior alfa ≥ 200, esquinas redondeadas.
4. **Interacción** — rango 4 bloques (con wrap), oclusión de bloques y entidades por raycast, bloque vecino sin auto-oclusión, `execute` emite el evento del protocolo.
5. **Audio posicional** — distancia mínima por wrap, paneo, atenuación, rango audible.
6. **HUD e inventario** — corazones/inmortalidad, rubíes dinámicos, 25 slots, cambio de ítem en mano con evento de red, SetItemByIndex, chat, pausa.
7. **Protocolo binario** — Big-Endian, UTF-8 multibyte, encode de Login/Ping/Done/Chat/Move/Interact/SetItemHand/SetPause, parse de los 25+ DataPackets del servidor.
8. **Física y cámara** — gravedad, salto Mario, movimiento continuo con wrap, vuelo, cámara sin saltos y con clamp Y.
9. **Atlas de entidades** — selección de cuadrantes, animación de uso, coordenadas de mano.
10. **UI del protocolo** — ModalUI con respuesta serializada a bytes, parse de UIDatapacket.
11. **Polyfills ES3** — rAF, Date.now, `util.mod` con negativos.
12. **Render** — frame completo (cielo, sol, nubes, lluvia, bloques con textura y con color primario).
13. **Bucle integrado** — ticks, aterrizaje, avance del tiempo, emisión de selfMove.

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
│   ├── 03-config.js          OpCodes, AssetType, plataformas, clima, URLs
│   ├── 03-types.js           Point, Size, Rect, Color, AssetDef
│   ├── 04-eventemitter.js    EventEmitter por prototipos
│   ├── 05-textures.js        Color primario + caché ±1 pantalla con TTL 60 s
│   ├── 06-audio.js           Audio 3D posicional con degradación
│   ├── 07-world.js           Mundo wrap-X, indexado del protocolo, raycast
│   ├── 08-collision.js       Colisiones RGBA (entidades + fila superior bloques)
│   ├── 09-physics.js         Gravedad, salto Mario, vuelo
│   ├── 10-camera.js          Cámara continua con wrap-X y clamp Y
│   ├── 11-entities.js        Entity/Player, atlas 64×64, HAND_POINTS
│   ├── 12-input.js           Teclado + touch + mouse + gamepad
│   ├── 13-renderer.js        Canvas 2D, triple render wrap-X, clima, cielo
│   ├── 14-hud.js             HUD DOM: vida, rubíes, hotbar 1 slot, inventario 25
│   ├── 15-interact.js        Rango 4 bloques + raycast de oclusión
│   ├── 16-uiframe.js         ModalUI / SimpleUI / CustomUI del protocolo
│   └── 17-engine.js          Núcleo + API pública + parse/encode de paquetes
├── dist/
│   ├── retrodual2d.js        Fuente concatenado (legible, para depurar)
│   └── retrodual2d.min.js    Archivo único minificado para producción (ES3)
├── build/
│   ├── build.sh              Concatena + valida ES3 (acorn) + minifica
│   └── check-es3.js          Validador de sintaxis ES3 (tokens + parse)
├── tests/
│   ├── assert.js             Aserciones estilo JUnit (assertEqual, assertTrue…)
│   ├── dom-stub.js           DOM/canvas/Image stub para Node
│   ├── run-tests.js          Suite completa (245 aserciones, 13 grupos)
│   └── test-browser.html     La misma suite corriendo en navegador real
├── demo/
│   └── demo.html             Demo jugable sin servidor (texturas procedurales)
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

© 2026 **Creadores Program Entertainment** — <https://github.com/Creadores-Program>
Motor **RetroDual2D** para **CreadorCraft**. Licencia MIT (ver `LICENSE`).
