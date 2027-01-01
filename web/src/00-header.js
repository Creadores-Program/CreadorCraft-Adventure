/*!
 * CreadorCraft Adventure — Cliente (ES3 / HTML 2009)
 * (c) 2026 Creadores Program Entertainment
 * https://github.com/Creadores-Program/CreadorCraft-Adventure
 *
 * Arquitectura (concatenado en orden por build/build.js):
 *   00-header.js    - Este banner
 *   01-compat.js    - Polyfills ES3 (Date.now, forEach, indexOf...)
 *   02-buf.js       - CCABuf: lector/escritor binario Big-Endian (UTF-8 manual)
 *   03-http.js      - Cadena HTTP: fetch > XMLHttpRequest > ActiveXObject
 *   04-ws.js        - WebSocket con cadena de fallbacks de constructores
 *   05-proto.js     - DataPackets del protocolo + byte de plataforma
 *                     detectada del LoginDatapacket (paridad con
 *                     Protocol-Doc / ProtocolLib; respaldo 0x12 Web)
 *   06-auth.js      - API de autenticación (wakeup/login/get-ticket)
 *   07-store.js     - Persistencia: IndexedDB > localStorage > sessionStorage/cookies > memoria
 *   08-audio.js     - Clic de UI + música del menú (.ogg con respaldo silencioso)
 *   09-theme.js     - Tema medieval + colores personalizables (input color + hex ES3)
 *   10-ui.js        - Pantallas, splash, menús, Configuración por categorías,
 *                      modal, orientación, pantalla completa
 *   11-game.js      - Sesión de juego: glue de red <-> motor RetroDual2D (desacoplado)
 *   12-main.js      - Arranque
 *   13-cinematics.js - Cinemáticas de fondo del menú (precarga + rotación 2 min)
 *   14-discord.js    - Rich Presence de Discord (puente con el wrapper
 *                      JavaFX: 3 estados, i18n, dedup/debounce, no-op sin él)
 *
 * El motor RetroDual2D se carga bajo demanda al entrar a un servidor;
 * si falla, la interfaz local sigue siendo navegable.
 */
(function (window) {
    var CCAW = window.CCAW = window.CCAW || {};
    CCAW.version = '1.0.0';
    CCAW.config = window.CCAW_CONFIG || {};
})(this);
