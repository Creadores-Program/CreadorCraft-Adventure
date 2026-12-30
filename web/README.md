# CreadorCraft Adventure — Cliente Web

Cliente web oficial de **CreadorCraft Adventure** (Creadores Program Entertainment), construido con retrocompatibilidad estricta: **ECMAScript 3**, **HTML 2009** y **CSS 2009**.

## Características

- **Desacoplado del motor RetroDual2D/RetroDualJS**: la UI, el onboarding, el inicio de sesión, los menús, la configuración, la lista de servidores y las peticiones de wakeup funcionan aunque el motor 2D falle al iniciar (se carga bajo demanda solo al entrar a un servidor).
- **Localización estática en build**: inglés (`en`), español (`es`), portugués (`pt`), italiano (`it`) y francés (`fr`). El cliente resultante **no parsea JSON en runtime** ni cambia de idioma dinámicamente: cada idioma vive en `/<lang>/` con su propio manifest PWA. La raíz (`/`) redirige por `navigator.language` sin subetiquetas de país, con respaldo a `en`.
- **Paridad binaria con el protocolo oficial**: capa `DataPacket` alineada con [CreadorCraft-Adventure-ProtocolLib](https://github.com/Creadores-Program/CreadorCraft-Adventure-ProtocolLib) (wire `[opcode:u8][payload]`, Big-Endian, strings `ushort`+UTF-8, coordenadas `*100`). Verificada con tests autónomos y cruzados contra la librería oficial compilada.
- **Cadena WebSocket con fallbacks**: `window.WebSocket || webkitWebSocket || MozWebSocket || OWebSocket || msWebSocket`; si no existe ninguno, estado de error limpio sin romper la UI local.
- **Cadena HTTP**: `fetch` > `XMLHttpRequest` > `ActiveXObject` (POST binario `application/octet-stream`).
- **Autenticación**: `/login` y `/get-ticket` contra la API oficial (`creadorcraft-adventure-auth.onrender.com`) con enlace directo al bot de Discord; `POST /wakeup` con `0x00` al entrar (respuesta ignorada).
- **Persistencia con fallbacks**: IndexedDB > localStorage > sessionStorage/cookies > memoria.
- **UI local ampliada**: paneles de personalización (colores de marco y botones con `<input type="color">` y respaldo ES3 de muestras + hex), gestor de servidores de comunidad (añadir/editar/eliminar/conectar), botón condicional de pantalla completa.
- **Orientación horizontal obligatoria** con aviso de bloqueo en vertical.
- **Splash Creadores Program Entertainment**: el logotipo cubre el 100% de la pantalla conservando su relación de aspecto, con fadeIn del logo, flip 3D de "Entertainment" **sin fadeIn** (respaldo por escala 2D), expansión y fadeOut.
- **Audio**: clic de UI **solo** en controles de interfaz (nunca en acciones de juego), inmediato y sin fadeIn; la música del menú se comporta como un reproductor: se atenúa mientras suena el clic y regresa con fade-in al terminar (patrón de notificación). Sin trucos anti-autoplay.

## Estructura

```
web/
├── index.tpl.html        Plantilla ({{STR:clave}} = localización estática)
├── lang/                 Traducciones fuente (en, es, pt, it, fr)
├── src/                  Módulos ES3 (concatenados en orden)
│   ├── 00-header.js     Banner + namespace CCAW
│   ├── 01-compat.js     Polyfills ES3 (Date.now, indexOf, forEach, eventos)
│   ├── 02-buf.js        CCABuf: lector/escritor binario BE (UTF-8 manual)
│   ├── 03-http.js       fetch > XHR > ActiveXObject
│   ├── 04-ws.js         WebSocket con cadena de fallbacks
│   ├── 05-proto.js      DataPackets del protocolo (paridad ProtocolLib)
│   ├── 06-auth.js       wakeup / login / get-ticket
│   ├── 07-store.js      IndexedDB > localStorage > sessionStorage/cookies > memoria
│   ├── 08-audio.js      Clic de UI + música del menú (ducking de reproductor)
│   ├── 09-theme.js      Tema medieval de icon.png + colores personalizables
│   ├── 10-ui.js         Pantallas, splash, menús, modal, orientación, fullscreen
│   ├── 11-game.js       Sesión de juego: red <-> RetroDual2D (desacoplado)
│   └── 12-main.js       Arranque
├── build/
│   ├── build.js         Localización estática + minificación + dist
│   └── check-es3.js      Validador de sintaxis ES3 (acorn ecmaVersion 3)
├── tests/
│   ├── protocol-test.js     Paridad binaria (autónoma + cruzada con ProtocolLib)
│   └── integration-server.js Servidor WS de integración (usa ProtocolLib)
├── assets/
│   ├── icon.png         Logo (fuente de la paleta medieval)
│   ├── title.png        Título del juego
│   ├── creadoresprogram.jpg  Logo del splash
│   ├── max.png          Personaje (avatar de cuenta)
│   └── audio/           click.ogg y menu.ogg (respaldo silencioso si faltan)
└── dist/                (generado) Salida del build
    ├── index.html       Redirección de raíz por idioma
    ├── <lang>/          Página minificada + manifest + js
    └── debug/<lang>/    Versión sin minificar
```

## Build

```bash
# 1) Motor (web/build copia RetroDualJS/dist/retrodual2d*.js)
cd RetroDualJS && npm install && bash build/build.sh && cd ..

# 2) Cliente web
cd web && npm install && node build/build.js

# 3) Tests de paridad del protocolo
node tests/protocol-test.js

# (Opcional) Paridad cruzada contra ProtocolLib compilado:
CCA_PROTOLIB_DIST=/ruta/a/CreadorCraft-Adventure-ProtocolLib/typescript/dist/cjs/org/CreadoresProgram/CCAProtocol/index.js \
  node tests/protocol-test.js
```

El CI de GitHub Actions (job `buildweb` en `.github/workflows/Build.yml`) ejecuta todo esto y despliega `web/dist` a GitHub Pages con `peaceiris/actions-gh-pages`. Como este repositorio usa objetos SHA-256, el paso de despliegue define `GIT_DEFAULT_HASH: sha256` para que el `git init` interno de la action sea compatible con el formato del remoto (sin esa variable, la primera publicación de `gh-pages` falla con el error *"the receiving end does not support this repository's hash algorithm"*).

## Notas de protocolo

- El `LoginDatapacket` (`0x01`) usa plataforma `WEB` (`0x12`), el idioma estático del build codificado ISO-639-1 en 2 bytes, protocolo `0x01` y el ticket de 6 bytes de `/get-ticket`.
- Keepalive: `PingDatapacket` cada 15s y watchdog de 120s sin datos.
- Al recibir `AssetsPacket` + `LevelPacket` se avanza a "¡Entrando!" y se envía `DoneDatapacket`.
- `MoveDatapacket` del jugador local usa ID mundial `0` (convención de Protocol-Doc).
- `SetItemHandDatapacket` es `unsigned short` (según ProtocolLib).
- Respuestas de UI: `UIDatapacket` (`0x1F`) Modal/Simple/Custom según el schema de `UIResponse`.

## Audio

`assets/audio/click.ogg` (clic de UI) y `assets/audio/menu.ogg` (música instrumental medieval épica del menú) ya forman parte del repositorio. Si faltaran, el cliente mantiene un respaldo silencioso y seguro (ningún error, ninguna interrupción).

## Controles (dentro del juego, motor RetroDual2D)

- **PC**: A/D (o W/A/S/D) para moverse, clic para interactuar, E/T/Esc para inventario/chat/pausa.
- **Móvil/tablet**: botones táctiles de movimiento, barra superior de chat/pausa, hotbar inferior.
- **Gamepad**: cruceta + A/B interactuar, X inventario, Y chat, Start pausa.
